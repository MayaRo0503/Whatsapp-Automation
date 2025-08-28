/**
 * Google Sheets: YES sheet (A:H) + Broadcast logs + (optional) DNC logging.
 * Columns (YES): phone | name | answer | opt_in_at | last_user_msg_at | last_contacted_at | last_campaign | last_status
 */
const { google } = require("googleapis");
const { loadEnv } = require("../config/env");
const { logger } = require("../utils/logger");
const { normalizeMsisdn } = require("../utils/parsing");

const env = loadEnv();

const writeAuth = new google.auth.GoogleAuth({
  keyFile: env.GOOGLE_KEYFILE,
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});
const readAuth = new google.auth.GoogleAuth({
  keyFile: env.GOOGLE_KEYFILE,
  scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
});

const sheetsWrite = google.sheets({ version: "v4", auth: writeAuth });
const sheetsRO = google.sheets({ version: "v4", auth: readAuth });

/** Quote sheet names that include spaces/hebrew/special chars for A1 notation */
function quoteSheetIfNeeded(name) {
  return /[^A-Za-z0-9_]/.test(name)
    ? `'${String(name).replace(/'/g, "''")}'`
    : name;
}

async function appendRow(range, values) {
  const { data } = await sheetsWrite.spreadsheets.values.append({
    spreadsheetId: env.SPREADSHEET_ID,
    range,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [values] },
  });
  logger.info(`✅ append ${range} -> ${data?.updates?.updatedRange || "?"}`);
}

/** Read YES rows (A:H) */
async function getYesRows() {
  const sheetRef = quoteSheetIfNeeded(env.SHEET_NAME);
  const range = `${sheetRef}!A:H`;
  const { data } = await sheetsRO.spreadsheets.values.get({
    spreadsheetId: env.SPREADSHEET_ID,
    range,
  });
  return data.values || [];
}

/** Update one cell by A1 */
async function updateYesCell(a1Notation, value) {
  await sheetsWrite.spreadsheets.values.update({
    spreadsheetId: env.SPREADSHEET_ID,
    range: a1Notation,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [[value]] },
  });
}

/** Log campaign head (Broadcast_Log) */
async function logCampaignHead(row) {
  await appendRow(`${env.BCAST_LOG_SHEET_NAME}!A:I`, row);
}

/** Log recipient row (Broadcast_Recipients) */
async function logRecipientRow(row) {
  await appendRow(`${env.BCAST_RECIPIENTS_SHEET_NAME}!A:I`, row);
}

/** ✅ NEW: check if a campaignId already exists in Broadcast_Log column A */
async function campaignIdExists(campaignId) {
  if (!campaignId) return false;
  const sheetRef = quoteSheetIfNeeded(env.BCAST_LOG_SHEET_NAME);
  const { data } = await sheetsRO.spreadsheets.values.get({
    spreadsheetId: env.SPREADSHEET_ID,
    range: `${sheetRef}!A:A`,
  });
  const rows = data.values || [];
  const target = String(campaignId).trim();
  for (let i = 1; i < rows.length; i++) {
    const cell = String(rows[i]?.[0] || "").trim();
    if (cell && cell === target) return true;
  }
  return false;
}

/** ✅ Save one YES row (A:H) with defaults */
async function saveYesRow({
  phone,
  name = "",
  answer = "YES",
  optInAt = new Date().toISOString(),
  lastUserMsgAt = new Date().toISOString(),
  lastContactedAt = "",
  lastCampaign = "",
  lastStatus = "",
}) {
  const sheetRef = quoteSheetIfNeeded(env.SHEET_NAME);
  const range = `${sheetRef}!A:H`;
  const msisdn = normalizeMsisdn(phone);
  const row = [
    msisdn,
    name || "",
    answer,
    optInAt,
    lastUserMsgAt,
    lastContactedAt,
    lastCampaign,
    lastStatus,
  ];
  await appendRow(range, row);
}

/* Build a Set of phones that are in YES sheet */
async function getYesPhonesSet() {
  const rows = await getYesRows();
  const out = new Set();
  for (let i = 1; i < rows.length; i++) {
    const p = normalizeMsisdn(rows[i][0] || "");
    if (p) out.add(p);
  }
  return out;
}

/** ✅ find row index in YES by phone (fresh A:A read) */
async function findYesRowIndexByPhone(phone) {
  const target = normalizeMsisdn(phone);
  const sheetRef = quoteSheetIfNeeded(env.SHEET_NAME);
  const { data } = await sheetsRO.spreadsheets.values.get({
    spreadsheetId: env.SPREADSHEET_ID,
    range: `${sheetRef}!A:A`,
  });
  const rows = data.values || [];
  for (let i = 1; i < rows.length; i++) {
    const cell = normalizeMsisdn((rows[i]?.[0] ?? "").toString().trim());
    if (cell && cell === target) return i + 1;
  }
  return null;
}

/** 🔎 return name (col B) by phone from YES sheet; "" if not found/empty */
async function findYesNameByPhone(phone) {
  const msisdn = normalizeMsisdn(phone);
  const rows = await getYesRows();
  for (let i = 1; i < rows.length; i++) {
    const p = normalizeMsisdn(rows[i][0] || "");
    if (p && p === msisdn) {
      return String(rows[i][1] || ""); // column B = name
    }
  }
  return "";
}

/** Get sheetId (numeric) by name — needed for DeleteDimensionRequest */
async function getSheetIdByName(name) {
  const meta = await sheetsRO.spreadsheets.get({
    spreadsheetId: env.SPREADSHEET_ID,
  });
  const sheet = meta.data.sheets.find((s) => s.properties.title === name);
  return sheet?.properties?.sheetId ?? null;
}

/** ❌ Remove a row from YES by row index (1-based, including header) */
async function removeYesByRowIndex(rowIndex) {
  if (!rowIndex || rowIndex <= 1) return;
  const sheetId = await getSheetIdByName(env.SHEET_NAME);
  if (sheetId == null) throw new Error("YES sheetId not found");

  const startIndex = rowIndex - 1;
  const endIndex = rowIndex;

  await sheetsWrite.spreadsheets.batchUpdate({
    spreadsheetId: env.SPREADSHEET_ID,
    requestBody: {
      requests: [
        {
          deleteDimension: {
            range: { sheetId, dimension: "ROWS", startIndex, endIndex },
          },
        },
      ],
    },
  });

  logger.info(`🗑️ Removed YES row at index ${rowIndex}`);
}

/** ❌ Remove by phone – double-check cell value before delete */
async function removeYesByPhone(phone) {
  const sheetRef = quoteSheetIfNeeded(env.SHEET_NAME);
  const target = normalizeMsisdn(phone);
  const rowIndex = await findYesRowIndexByPhone(target);
  if (!rowIndex) {
    logger.warn(`removeYesByPhone: phone ${target} not found – skip`);
    return false;
  }
  const { data } = await sheetsRO.spreadsheets.values.get({
    spreadsheetId: env.SPREADSHEET_ID,
    range: `${sheetRef}!A${rowIndex}:A${rowIndex}`,
  });
  const verify = normalizeMsisdn((data.values?.[0]?.[0] ?? "").toString());
  if (verify !== target) {
    logger.error(
      `ABORT DELETE: row ${rowIndex} holds ${verify}, not ${target}`
    );
    return false;
  }
  await removeYesByRowIndex(rowIndex);
  return true;
}

/** 📝 Optional: append NO/unsubscribe into DNC sheet if configured */
async function appendDncRow({ phone, name = "", reason = "NO" }) {
  if (!env.DNC_SHEET_ID) return;
  const sheetRef = quoteSheetIfNeeded(env.DNC_SHEET_NAME || "Sheet1");
  const rng = `${sheetRef}!A:C`; // phone | name | reason
  await sheetsWrite.spreadsheets.values.append({
    spreadsheetId: env.DNC_SHEET_ID,
    range: rng,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [[normalizeMsisdn(phone), name, reason]] },
  });
  logger.info(`📝 DNC logged for ${phone} (${reason})`);
}

module.exports = {
  quoteSheetIfNeeded,
  getYesRows,
  appendRow,
  updateYesCell,
  logCampaignHead,
  logRecipientRow,
  campaignIdExists, // ✅ EXPORT

  // YES helpers
  saveYesRow,
  getYesPhonesSet,
  findYesRowIndexByPhone,
  removeYesByRowIndex,
  findYesNameByPhone,
  removeYesByPhone,
  appendDncRow,
};
