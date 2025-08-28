/**
 * Opt-in service:
 * - load all contacts from Drive folder
 * - load all phones from YES sheet
 * - return delta: contacts not present in YES AND not in DNC
 *
 * Notes:
 * - We keep Google Sheets reads as-is (minimal change).
 * - We add a runtime DNC guard check (Redis + in-memory fallback) per phone.
 * - dnc.guard.has() is O(1) due to Redis Set + memory caching.
 */

const { loadContactsFromDriveFolder } = require("./drive.service");
const { getYesRows } = require("./sheets.service");
const { normalizeMsisdn } = require("../utils/parsing");

// NEW: DNC runtime guard — blocks phones that replied "NO"/"הסר" previously
// This uses Redis (key: dnc:phones) with an in-memory Set fallback.
const { has: dncHas } = require("./dnc.guard");

/** Build a Set of phones that already opted-in (YES sheet). */
async function getYesPhonesSet() {
  const rows = await getYesRows(); // A:H (header in row 0)
  const out = new Set();

  // start from i=1 to skip header row
  for (let i = 1; i < rows.length; i++) {
    const phone = normalizeMsisdn(rows[i][0] || "");
    if (phone) out.add(phone);
  }
  return out;
}

/**
 * Returns targets for the initial opt-in template:
 * [{ phone, name }] extracted from Drive files,
 * filtered to exclude phones already in YES,
 * and filtered to exclude phones in DNC (Do-Not-Contact).
 *
 * Why check DNC here?
 * - This prevents sending opt-in again to unsubscribed numbers.
 * - dnc.guard.has() hits Redis O(1); if Redis is down, it falls back
 *   to an in-memory Set (warmed at boot), so runtime is still fast.
 */
async function getOptInTargets() {
  // 1) Load unique contacts from Drive (heuristics & normalization are done there)
  const driveContacts = await loadContactsFromDriveFolder(); // [{ phone, name }]

  // 2) Build a Set of phones already in YES (they must not get opt-in again)
  const yesPhones = await getYesPhonesSet();

  // 3) Filter: not in YES, not in DNC
  const targets = [];
  for (const c of driveContacts) {
    const p = normalizeMsisdn(c.phone);
    if (!p) continue;

    // Skip if already approved (YES sheet)
    if (yesPhones.has(p)) continue;

    // NEW: Skip if in DNC (Redis/in-memory) — prevents opt-in to unsubscribers
    // Note: dncHas(p) is async; it will:
    //   - check in-memory Set first (O(1)),
    //   - then Redis SISMEMBER (O(1)),
    //   - degrade gracefully if Redis is unavailable.
    if (await dncHas(p)) continue;

    targets.push({ phone: p, name: c.name || "" });
  }

  return targets;
}

module.exports = { getOptInTargets };
