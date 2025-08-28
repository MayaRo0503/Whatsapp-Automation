/**
 * Google Drive reader + XLSX extraction for contacts.
 * - Lists files in a folder (GSheet/XLSX)
 * - Extracts rows and detects phone/name columns
 */
const { google } = require("googleapis");
const XLSX = require("xlsx");
const { loadEnv } = require("../config/env");
const { logger } = require("../utils/logger");
const { normalizeMsisdn } = require("../utils/parsing");

const env = loadEnv();

// Readonly auth (Drive + Sheets)
const readAuth = new google.auth.GoogleAuth({
  keyFile: env.GOOGLE_KEYFILE,
  scopes: [
    "https://www.googleapis.com/auth/drive.readonly",
    "https://www.googleapis.com/auth/spreadsheets.readonly",
  ],
});
const drive = google.drive({ version: "v3", auth: readAuth });
const sheetsRO = google.sheets({ version: "v4", auth: readAuth });

// MIME constants
const MIME_GOOGLE_SHEET = "application/vnd.google-apps.spreadsheet";
const MIME_XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// Heuristics/headers like in your previous code
const PHONE_HEADER_HINTS = (
  process.env.PHONE_COLUMN_HINT ||
  "phone,טלפון,מספר,msisdn,mobile,טלפון נייד,מספר טלפון"
)
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

const NAME_HEADER_HINTS = (
  process.env.NAME_COLUMN_HINT || "name,full name,שם,שם פרטי,שם מלא"
)
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

/** Detect phone/name columns and produce [{phone,name}] */
function extractContactsFromRows(rows) {
  if (!rows?.length) return [];

  const header = rows[0].map((h) => String(h || "").trim());
  const lower = header.map((h) => h.toLowerCase());

  // locate phone
  let phoneIdx = -1;
  for (let i = 0; i < lower.length; i++) {
    if (PHONE_HEADER_HINTS.includes(lower[i])) {
      phoneIdx = i;
      break;
    }
  }
  if (phoneIdx === -1) {
    // heuristic: column with mostly numeric phone-like strings
    for (let i = 0; i < header.length; i++) {
      const sample = rows
        .slice(1, Math.min(rows.length, 25))
        .map((r) => normalizeMsisdn(r[i] || ""));
      const good = sample.filter((s) => s.length >= 8);
      if (good.length >= Math.max(3, Math.ceil(sample.length * 0.6))) {
        phoneIdx = i;
        break;
      }
    }
  }

  // locate name (optional)
  let nameIdx = -1;
  for (let i = 0; i < lower.length; i++) {
    if (NAME_HEADER_HINTS.includes(lower[i])) {
      nameIdx = i;
      break;
    }
  }

  if (phoneIdx === -1) return [];

  const out = [];
  for (let r = 1; r < rows.length; r++) {
    const rawPhone = rows[r][phoneIdx];
    if (!rawPhone) continue;
    const phone = normalizeMsisdn(rawPhone);
    if (!phone) continue;
    const name = nameIdx !== -1 ? String(rows[r][nameIdx] || "").trim() : "";
    out.push({ phone, name });
  }
  return out;
}

async function extractContactsFromGoogleSheet(spreadsheetId) {
  const meta = await sheetsRO.spreadsheets.get({ spreadsheetId });
  const sheetTitle = meta.data.sheets?.[0]?.properties?.title || "Sheet1";
  const { data } = await sheetsRO.spreadsheets.values.get({
    spreadsheetId,
    range: `${sheetTitle}!A:Z`,
  });
  return extractContactsFromRows(data.values || []);
}

async function extractContactsFromXlsx(fileId) {
  const res = await drive.files.get(
    { fileId, alt: "media" },
    { responseType: "arraybuffer" }
  );
  const wb = XLSX.read(res.data, { type: "buffer" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
  return extractContactsFromRows(rows);
}

async function listInputFilesInFolder(folderId) {
  const q = `'${folderId}' in parents and trashed=false and (mimeType='${MIME_GOOGLE_SHEET}' or mimeType='${MIME_XLSX}')`;
  const out = [];
  let pageToken;
  do {
    const { data } = await drive.files.list({
      q,
      fields: "nextPageToken, files(id,name,mimeType)",
      pageSize: 1000,
      pageToken,
    });
    out.push(...(data.files || []));
    pageToken = data.nextPageToken;
  } while (pageToken);

  // Optional filename prefix filter
  const prefix = (process.env.FILE_NAME_PREFIX || "").toLowerCase();
  return prefix
    ? out.filter((f) => (f.name || "").toLowerCase().startsWith(prefix))
    : out;
}

/** Public: load all unique contacts from the configured Drive folder */
async function loadContactsFromDriveFolder() {
  const files = await listInputFilesInFolder(env.DRIVE_FOLDER_ID);
  logger.info(`📁 Drive: found ${files.length} files`);

  const map = new Map(); // phone -> {phone,name}

  for (const f of files) {
    try {
      const contacts =
        f.mimeType === MIME_GOOGLE_SHEET
          ? await extractContactsFromGoogleSheet(f.id)
          : await extractContactsFromXlsx(f.id);

      logger.info(`📄 ${f.name} -> ${contacts.length} contacts`);
      for (const c of contacts) {
        if (!map.has(c.phone)) map.set(c.phone, c);
      }
    } catch (e) {
      logger.warn(`Failed reading ${f.name}: ${e.message}`);
    }
  }

  return Array.from(map.values());
}

module.exports = { loadContactsFromDriveFolder };
