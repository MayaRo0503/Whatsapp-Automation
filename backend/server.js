/**
 * WhatsApp → Webhook + Drive scanner → Google Sheets
 * --------------------------------------------------
 * - Scans a Drive folder for Google Sheets / XLSX files
 * - Extracts phone + name columns
 * - Sends a template (or text) to each unique phone
 * - Saves "YES" replies to a target Google Sheet with Phone+Name
 * - Optionally logs "NO" to a separate Google Sheet
 *
 * Endpoints:
 *   GET  /webhook                  (Verify)
 *   POST /webhook                  (Receive WA events)
 *   GET  /run-scan                 (Scan Drive folder and send messages)
 *   GET  /send/:msisdn             (Force send to one number - uses SEND_MODE)
 *   GET  /send-text/:msisdn        (Force send text to one number)
 */

require("dotenv").config();
const express = require("express");
const axios = require("axios");
const { google } = require("googleapis");
const XLSX = require("xlsx");

const app = express();
app.use(express.json());

/* ============ ENV ============ */

// WhatsApp
const PORT = process.env.PORT || 8080;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN;
const PHONE_NUMBER_ID = process.env.WABA_PHONE_NUMBER_ID;
const ACCESS_TOKEN = process.env.WABA_ACCESS_TOKEN;
const TEMPLATE_NAME = process.env.TEMPLATE_NAME || "opt_in_question";
const TEMPLATE_LANG = process.env.TEMPLATE_LANG || "he";
const SEND_MODE = (process.env.SEND_MODE || "template").toLowerCase(); // "template" | "text"

// YES target sheet
const SPREADSHEET_ID = process.env.SPREADSHEET_ID; // Required for saving YES
const SHEET_NAME = process.env.SHEET_NAME || "WhatsApp Yes Only"; // e.g. "גיליון1" or "Sheet1"
const SAVE_RANGE = process.env.SAVE_RANGE || `${SHEET_NAME}!A:D`;

// Optional NO logging sheet (if you want to track NO answers)
const DNC_SHEET_ID = process.env.DNC_SHEET_ID || ""; // optional
const DNC_SHEET_NAME = process.env.DNC_SHEET_NAME || "Sheet1";

// Drive scanning
const DRIVE_FOLDER_ID = process.env.DRIVE_FOLDER_ID; // Required
const FILE_NAME_PREFIX = (process.env.FILE_NAME_PREFIX || "").toLowerCase(); // Optional filename prefix filter
const PHONE_HEADER_HINTS = (
  process.env.PHONE_COLUMN_HINT ||
  "phone,טלפון,מספר,msisdn,mobile,טלפון נייד,מספר טלפון"
)
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);
const NAME_HEADER_HINTS = (
  process.env.NAME_COLUMN_HINT || "name,full name,שם,שם מלא"
)
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

// Default text if you choose SEND_MODE=text
const TEXT_MESSAGE =
  process.env.TEXT_MESSAGE || "היי, אשמח לאשר קבלת עדכונים, עני כן או לא";

// Service Account key file (JSON)
const SERVICE_ACCOUNT_KEYFILE =
  process.env.GOOGLE_KEYFILE || "wa-sheets-bot.json";

/* ============ Google Auth ============ */

const writeAuth = new google.auth.GoogleAuth({
  keyFile: SERVICE_ACCOUNT_KEYFILE,
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});
const sheetsWrite = google.sheets({ version: "v4", auth: writeAuth });

const readAuth = new google.auth.GoogleAuth({
  keyFile: SERVICE_ACCOUNT_KEYFILE,
  scopes: [
    "https://www.googleapis.com/auth/drive.readonly",
    "https://www.googleapis.com/auth/spreadsheets.readonly",
  ],
});
const drive = google.drive({ version: "v3", auth: readAuth });
const sheetsRO = google.sheets({ version: "v4", auth: readAuth });

/* ============ MIME types (declare ONCE) ============ */
const MIME_GOOGLE_SHEET = "application/vnd.google-apps.spreadsheet";
const MIME_XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/* ============ In-memory map: phone → name ============ */
/** Filled during a Drive scan, then used by the webhook to save YES with name */
const phoneToName = new Map();

/* ============ Helpers ============ */

/** Normalize any phone string to digits only (e.g. "+972-52-..." → "97252...") */
function normalizeMsisdn(msisdn = "") {
  return String(msisdn).replace(/[^\d]/g, "");
}

/** Normalize a short answer and test YES/NO in he/en */
function isYes(val = "") {
  const t = String(val).trim().toLowerCase();
  return t === "yes" || t === "כן";
}
function isNo(val = "") {
  const t = String(val).trim().toLowerCase();
  return t === "no" || t === "לא";
}

/** Try to extract YES/NO from any WA message shape */
function extractAnswerFromMessage(msg = {}) {
  const type = msg.type;

  // 1) plain text
  if (type === "text") {
    const text = msg.text?.body ?? "";
    if (isYes(text)) return "YES";
    if (isNo(text)) return "NO";
  }

  // 2) template quick reply "button"
  if (type === "button") {
    // WhatsApp can give both .payload and .text for the pressed button
    const payload = msg.button?.payload ?? "";
    const text = msg.button?.text ?? "";
    if (isYes(payload) || isYes(text)) return "YES";
    if (isNo(payload) || isNo(text)) return "NO";
  }

  // 3) interactive reply
  if (type === "interactive") {
    const id =
      msg.interactive?.button_reply?.id ||
      msg.interactive?.list_reply?.id ||
      "";
    const title =
      msg.interactive?.button_reply?.title ||
      msg.interactive?.list_reply?.title ||
      "";
    if (isYes(id) || isYes(title)) return "YES";
    if (isNo(id) || isNo(title)) return "NO";
  }

  return ""; // unknown
}

/** Returns the target range to append into (prefers SAVE_RANGE if provided) */
function resolveAppendRange() {
  if (process.env.SAVE_RANGE && process.env.SAVE_RANGE.includes("!")) {
    return process.env.SAVE_RANGE; // e.g. "Sheet1!A:C" or "גיליון1!A:C"
  }
  // fallback – use the sheet name + 3 columns (phone, name, answer)
  return `${SHEET_NAME}!A:C`;
}

/** Append one row to a Google Sheet with clear error logging */
async function appendRow({ spreadsheetId, range, row }) {
  try {
    const resp = await sheetsWrite.spreadsheets.values.append({
      spreadsheetId,
      range,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: [row] },
    });
    const updates = resp?.data?.updates;
    console.log(
      `✅ Appended to ${range} | updatedRange=${updates?.updatedRange || "?"}`
    );
  } catch (err) {
    // show full Google error to the console
    const gerr = err?.response?.data || err;
    console.error(
      "❌ Google Sheets append failed:",
      JSON.stringify(gerr, null, 2)
    );
    throw err;
  }
}

/** Save a YES record (Phone, Name, YES) */
async function saveYesResponse(phone) {
  if (!SPREADSHEET_ID) {
    console.warn("⚠️ SPREADSHEET_ID is missing. Skipping YES save.");
    return;
  }
  const range = resolveAppendRange();
  const name = phoneToName.get(phone) || ""; // may be empty if not scanned
  await appendRow({
    spreadsheetId: SPREADSHEET_ID,
    range,
    row: [phone, name, "YES"], // 3 columns: phone | name | answer
  });
  console.log(`📄 Saved YES | phone=${phone} name="${name}" range=${range}`);
}

/** Optionally save a NO record to a separate sheet */
async function saveNoOptional(phone) {
  if (!DNC_SHEET_ID) return; // not configured
  const range = `${DNC_SHEET_NAME}!A:C`; // phone | name | answer
  const name = phoneToName.get(phone) || "";
  await appendRow({
    spreadsheetId: DNC_SHEET_ID,
    range,
    row: [phone, name, "NO"],
  });
  console.log(
    `📝 Logged NO to DNC sheet | phone=${phone} name="${name}" range=${range}`
  );
}

/* ============ Webhook: Verify ============ */
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    console.log("✅ Webhook verified successfully");
    return res.status(200).send(challenge);
  }
  console.log("❌ Webhook verification failed");
  return res.sendStatus(403);
});

/* ============ Webhook: Receive ============ */
app.post("/webhook", async (req, res) => {
  res.sendStatus(200); // respond immediately

  try {
    const entry = req.body.entry?.[0];
    const value = entry?.changes?.[0]?.value;

    // Delivery / read statuses etc.
    const st = value?.statuses?.[0];
    if (st) {
      console.log("📦 Delivery status:", JSON.stringify(st, null, 2));
      if (st.status === "failed" && st.errors?.length) {
        const err = st.errors[0];
        console.log(
          `❌ Send failed | to=${st.recipient_id} code=${err.code} title="${
            err.title
          }" details="${err.details || ""}"`
        );
      }
    }
    // Incoming message
    const msg = value?.messages?.[0];
    if (!msg) return;

    const from = normalizeMsisdn(msg.from);
    const answer = extractAnswerFromMessage(msg);

    if (answer === "YES") {
      await saveYesResponse(from);
    } else if (answer === "NO") {
      await saveNoOptional(from);
      console.log(`🚫 User answered NO | phone=${from}`);
    } else {
      console.log(`ℹ️ Not a clear YES/NO (type=${msg.type}), ignoring.`);
    }
  } catch (e) {
    console.error(
      "⚠️ Webhook processing error:",
      e?.response?.data || e.message
    );
  }
});

/* ============ WhatsApp Send ============ */

async function sendTemplate(toMsisdn) {
  const url = `https://graph.facebook.com/v23.0/${PHONE_NUMBER_ID}/messages`;
  const body = {
    messaging_product: "whatsapp",
    to: normalizeMsisdn(toMsisdn),
    type: "template",
    template: { name: TEMPLATE_NAME, language: { code: TEMPLATE_LANG } },
  };
  const headers = {
    Authorization: `Bearer ${ACCESS_TOKEN}`,
    "Content-Type": "application/json",
  };
  const { data } = await axios.post(url, body, { headers });
  console.log(
    `📤 Template sent | to=${toMsisdn} id=${data?.messages?.[0]?.id || "?"}`
  );
  return data;
}

async function sendTextMessage(toMsisdn, message) {
  const url = `https://graph.facebook.com/v23.0/${PHONE_NUMBER_ID}/messages`;
  const body = {
    messaging_product: "whatsapp",
    to: normalizeMsisdn(toMsisdn),
    type: "text",
    text: { body: message },
  };
  const headers = {
    Authorization: `Bearer ${ACCESS_TOKEN}`,
    "Content-Type": "application/json",
  };
  const { data } = await axios.post(url, body, { headers });
  console.log(
    `📤 Text sent | to=${toMsisdn} id=${data?.messages?.[0]?.id || "?"}`
  );
  return data;
}

/** Optional: WA contacts check (not required) */
async function checkContact(msisdn) {
  const url = `https://graph.facebook.com/v23.0/${PHONE_NUMBER_ID}/contacts`;
  const body = {
    blocking: "wait",
    contacts: [normalizeMsisdn(msisdn)],
    force_check: true,
    messaging_product: "whatsapp",
  };
  const headers = {
    Authorization: `Bearer ${ACCESS_TOKEN}`,
    "Content-Type": "application/json",
  };
  const { data } = await axios.post(url, body, { headers });
  return data;
}

app.get("/check-contact/:msisdn", async (req, res) => {
  try {
    const data = await checkContact(req.params.msisdn);
    res.status(200).json(data);
  } catch (err) {
    console.error("check-contact error:", err?.response?.data || err.message);
    res.status(500).json(err?.response?.data || { error: "check failed" });
  }
});

/* ============ Drive scan: extract contacts (phone+name) ============ */

/**
 * Extract phone+name objects from a 2D rows array.
 * Returns: [{ phone:"9725...", name:"..." }, ...]
 */
function extractContactsFromRows(rows) {
  if (!rows?.length) return [];

  const header = rows[0].map((h) => String(h || "").trim());
  const lower = header.map((h) => h.toLowerCase());

  // locate phone column
  let phoneIdx = -1;
  for (let i = 0; i < lower.length; i++) {
    if (PHONE_HEADER_HINTS.includes(lower[i])) {
      phoneIdx = i;
      break;
    }
  }
  // heuristic if not found
  if (phoneIdx === -1) {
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

  // locate name column (optional)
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
    const msisdn = normalizeMsisdn(rawPhone);
    if (!msisdn) continue;
    const name = nameIdx !== -1 ? String(rows[r][nameIdx] || "").trim() : "";
    out.push({ phone: msisdn, name });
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
  const wsname = wb.SheetNames[0];
  const ws = wb.Sheets[wsname];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
  return extractContactsFromRows(rows);
}

/** List input files (GSheet/XLSX) within a Drive folder */
async function listInputFilesInFolder(folderId) {
  const q = `'${folderId}' in parents and trashed=false and (mimeType='${MIME_GOOGLE_SHEET}' or mimeType='${MIME_XLSX}')`;
  const out = [];
  let pageToken;
  do {
    const { data } = await drive.files.list({
      q,
      fields: "nextPageToken, files(id, name, mimeType)",
      pageSize: 1000,
      pageToken,
    });
    out.push(...(data.files || []));
    pageToken = data.nextPageToken;
  } while (pageToken);

  // Optional: filter by filename prefix
  return FILE_NAME_PREFIX
    ? out.filter((f) => f.name?.toLowerCase().startsWith(FILE_NAME_PREFIX))
    : out;
}

/** Scan Drive folder, send messages, and fill phoneToName for webhook usage */
async function scanAndSendFromFolder(folderId) {
  if (!folderId) throw new Error("DRIVE_FOLDER_ID is missing");

  const files = await listInputFilesInFolder(folderId);
  console.log(`📁 Found ${files.length} files in folder`);

  phoneToName.clear();
  const uniquePhones = new Set();

  for (const f of files) {
    try {
      let contacts = [];
      if (f.mimeType === MIME_GOOGLE_SHEET) {
        contacts = await extractContactsFromGoogleSheet(f.id);
      } else if (f.mimeType === MIME_XLSX) {
        contacts = await extractContactsFromXlsx(f.id);
      }
      console.log(`📄 ${f.name} (${f.mimeType}) — ${contacts.length} contacts`);

      for (const { phone, name } of contacts) {
        if (!uniquePhones.has(phone)) {
          phoneToName.set(phone, name || "");
          uniquePhones.add(phone);
        }
      }
    } catch (e) {
      console.error(`⚠️ Failed reading ${f.name}:`, e.message);
    }
  }

  const phones = Array.from(uniquePhones);
  console.log(`📚 Total unique phones to send: ${phones.length}`);

  let sent = 0,
    errors = 0;
  for (const msisdn of phones) {
    try {
      if (SEND_MODE === "text") {
        await sendTextMessage(msisdn, TEXT_MESSAGE);
      } else {
        await sendTemplate(msisdn);
      }
      sent++;
      console.log(`✅ Sent to ${msisdn}`);
    } catch (err) {
      errors++;
      console.log(
        `❌ Send error to ${msisdn}:`,
        err?.response?.data || err.message
      );
    }
    await new Promise((r) => setTimeout(r, 250)); // be gentle
  }

  console.log(`✔️ Scan complete: sent=${sent}, errors=${errors}`);
  return { sent, errors };
}

/* ============ Routes ============ */

app.get("/run-scan", async (_req, res) => {
  try {
    const out = await scanAndSendFromFolder(DRIVE_FOLDER_ID);
    res.status(200).json(out);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/send/:msisdn", async (req, res) => {
  try {
    const data =
      SEND_MODE === "text"
        ? await sendTextMessage(req.params.msisdn, TEXT_MESSAGE)
        : await sendTemplate(req.params.msisdn);
    res.status(200).json(data);
  } catch (err) {
    console.error(err?.response?.data || err.message);
    res.status(500).json(err?.response?.data || { error: "send failed" });
  }
});

app.get("/send-text/:msisdn", async (req, res) => {
  try {
    const data = await sendTextMessage(req.params.msisdn, TEXT_MESSAGE);
    res.status(200).json(data);
  } catch (err) {
    console.error(err?.response?.data || err.message);
    res.status(500).json(err?.response?.data || { error: "send failed" });
  }
});

app.get("/", (_, res) => res.send("OK"));

app.listen(PORT, () => {
  console.log(`🚀 Webhook server running on port ${PORT}`);
  console.log(
    `MODE=${SEND_MODE} | TEMPLATE=${TEMPLATE_NAME} (${TEMPLATE_LANG})`
  );
});
