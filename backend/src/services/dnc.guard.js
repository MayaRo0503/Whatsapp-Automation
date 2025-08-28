/**
 * DNC Guard (Do-Not-Contact) — Redis-backed with in-memory fallback.
 *
 * Goals:
 *  - O(1) runtime check: is a phone in DNC?
 *  - Keep Google Sheets (DNC sheet) as the audit log only.
 *  - Seed Redis set from Sheets on boot; update guard on every unsubscribe.
 *  - Optional periodic refresh to reconcile manual changes in Sheets.
 *
 * Public API:
 *  - init(): connect to Redis, seed from Sheets, start optional refresh timer
 *  - has(phone): check membership (in-memory Set -> Redis fallback)
 *  - add(phone): add to DNC (normalize, add to Redis + memory)
 *  - refreshFromSheets(): manual/periodic reconciliation from Sheets
 */
const { quoteSheetIfNeeded } = require("./sheets.service");
const IORedis = require("ioredis");
const { google } = require("googleapis");
const { loadEnv } = require("../config/env");
const { logger } = require("../utils/logger");
const { normalizeMsisdn } = require("../utils/parsing");

const env = loadEnv();

// ---- Redis key & refresh interval (optional) ----
const REDIS_KEY = "dnc:phones";
// optional: refresh every N seconds (0/undefined = disabled)
const REFRESH_SECONDS = Number(process.env.DNC_REFRESH_SECONDS || 0);

// ---- Sheets RO client (for seeding/refresh) ----
const readAuth = new google.auth.GoogleAuth({
  keyFile: env.GOOGLE_KEYFILE,
  scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
});
const sheetsRO = google.sheets({ version: "v4", auth: readAuth });

// ---- State ----
let redis; // ioredis client
const mem = new Set(); // in-memory fallback (and for ultra-fast checks)
let refreshTimer = null;

// ---- Helpers ----
function ensureRedis() {
  if (!redis) {
    // Create a lightweight client dedicated to DNC (safe even if BullMQ uses another client)
    redis = new IORedis(env.REDIS_URL, {
      maxRetriesPerRequest: null, // recommended with BullMQ; safe for our usage too
      enableReadyCheck: true,
    });
    redis.on("error", (e) => logger.warn(`[DNC] Redis error: ${e.message}`));
    redis.on("connect", () => logger.info("[DNC] Redis connected"));
  }
  return redis;
}

async function readPhonesFromDncSheet() {
  // If no DNC sheet configured — return empty list. We still use guard for runtime adds.
  if (!env.DNC_SHEET_ID) {
    logger.info("[DNC] No DNC_SHEET_ID configured; seed will be empty");
    return [];
  }
  const sheetRef = quoteSheetIfNeeded(env.DNC_SHEET_NAME || "Sheet1");
  const range = `${sheetRef}!A:A`;
  const { data } = await sheetsRO.spreadsheets.values.get({
    spreadsheetId: env.DNC_SHEET_ID,
    range,
  });

  const rows = data.values || [];
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const p = normalizeMsisdn(rows[i]?.[0] || "");
    if (p) out.push(p);
  }
  return out;
}

// ---- Public API ----

/** Initialize guard: connect Redis, seed from Sheets, start optional timer. */
async function init() {
  ensureRedis();

  try {
    const phones = await readPhonesFromDncSheet();
    if (phones.length) {
      // Seed into Redis and in-memory Set
      const pipeline = redis.pipeline();
      for (const p of phones) {
        mem.add(p);
        pipeline.sadd(REDIS_KEY, p);
      }
      await pipeline.exec();
      logger.info(`[DNC] Seeded ${phones.length} phones from Sheets`);
    } else {
      logger.info("[DNC] Seed: no phones loaded");
    }
  } catch (e) {
    logger.warn(`[DNC] Seed failed: ${e.message}`);
  }

  // Optional periodic refresh (disabled by default)
  if (REFRESH_SECONDS > 0 && !refreshTimer) {
    refreshTimer = setInterval(() => {
      refreshFromSheets().catch((e) =>
        logger.warn(`[DNC] Periodic refresh failed: ${e.message}`)
      );
    }, REFRESH_SECONDS * 1000);
    logger.info(`[DNC] Periodic refresh enabled: every ${REFRESH_SECONDS}s`);
  }
}

/** Check if phone is in DNC. Uses in-memory Set first, then Redis fallback. */
async function has(phone) {
  const msisdn = normalizeMsisdn(phone);
  if (!msisdn) return false;

  if (mem.has(msisdn)) return true;

  try {
    ensureRedis();
    const r = await redis.sismember(REDIS_KEY, msisdn);
    if (r) {
      // warm the in-memory cache for subsequent calls
      mem.add(msisdn);
      return true;
    }
  } catch (e) {
    // Redis unavailable — we degrade gracefully to in-memory only
    logger.warn(
      `[DNC] has(): Redis check failed, fallback to memory only (${e.message})`
    );
  }
  return false;
}

/** Add phone to DNC (normalize, add to Redis + memory). Idempotent. */
async function add(phone) {
  const msisdn = normalizeMsisdn(phone);
  if (!msisdn) return false;

  mem.add(msisdn);
  try {
    ensureRedis();
    await redis.sadd(REDIS_KEY, msisdn);
  } catch (e) {
    logger.warn(`[DNC] add(): Redis add failed (${e.message})`);
  }
  return true;
}

/** Full refresh from Sheets: add any new phones to Redis + in-memory Set. */
async function refreshFromSheets() {
  try {
    const phones = await readPhonesFromDncSheet();
    if (!phones.length) return 0;

    let added = 0;
    const pipeline = redis.pipeline();
    for (const p of phones) {
      if (!mem.has(p)) {
        mem.add(p);
        pipeline.sadd(REDIS_KEY, p);
        added++;
      }
    }
    if (added) await pipeline.exec();
    if (added)
      logger.info(`[DNC] Refreshed: added ${added} phones from Sheets`);
    return added;
  } catch (e) {
    logger.warn(`[DNC] refreshFromSheets(): ${e.message}`);
    return 0;
  }
}

module.exports = { init, has, add, refreshFromSheets };
