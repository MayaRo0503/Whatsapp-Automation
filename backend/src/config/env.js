/**
 * Centralized .env loading + validation
 */
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

function loadEnv() {
  const {
    PORT = 8080,

    VERIFY_TOKEN,
    WABA_PHONE_NUMBER_ID,
    WABA_ACCESS_TOKEN,

    WABA_API_BASE = "https://graph.facebook.com",
    WABA_API_VERSION = "v23.0",

    TEMPLATE_NAME = "opt_in_question",
    TEMPLATE_LANG = "he",

    PROMO_TEMPLATE_NAME = "promo_broadcast_he",
    PROMO_TEMPLATE_LANG = "he",

    REENGAGE_TEMPLATE_NAME = "reengage_open_window_he",
    REENGAGE_TEMPLATE_LANG = "he",

    // ✅ NEW: Drive folder for input contacts (Google Sheets/XLSX)
    DRIVE_FOLDER_ID,

    SPREADSHEET_ID,
    SHEET_NAME = "גיליון1",
    SAVE_RANGE = `${SHEET_NAME}!A:C`,

    // ✅ NEW (optional): DNC sheet for NO/unsubscribe logging
    DNC_SHEET_ID,
    DNC_SHEET_NAME = "Sheet1",

    BCAST_LOG_SHEET_NAME = "Broadcast_Log",
    BCAST_RECIPIENTS_SHEET_NAME = "Broadcast_Recipients",

    GOOGLE_KEYFILE = "./creds/wa-sheets-bot.json",

    REDIS_URL = "redis://localhost:6379",
    BROADCAST_RPS = 10,
    BROADCAST_CONCURRENCY = 5,
    BROADCAST_MAX_RETRIES = 3,

    FRONTEND_BASIC_USER = "admin",
    FRONTEND_BASIC_PASS = "admin",
    DNC_REFRESH_SECONDS,
  } = process.env;

  // Minimal required vars
  assert(VERIFY_TOKEN, "VERIFY_TOKEN is required");
  assert(WABA_PHONE_NUMBER_ID, "WABA_PHONE_NUMBER_ID is required");
  assert(WABA_ACCESS_TOKEN, "WABA_ACCESS_TOKEN is required");
  assert(SPREADSHEET_ID, "SPREADSHEET_ID is required");
  assert(GOOGLE_KEYFILE, "GOOGLE_KEYFILE is required");
  assert(DRIVE_FOLDER_ID, "DRIVE_FOLDER_ID is required"); // ✅ NEW

  return {
    PORT: Number(PORT),

    VERIFY_TOKEN,
    WABA_PHONE_NUMBER_ID,
    WABA_ACCESS_TOKEN,

    WABA_API_BASE,
    WABA_API_VERSION,

    TEMPLATE_NAME,
    TEMPLATE_LANG,

    PROMO_TEMPLATE_NAME,
    PROMO_TEMPLATE_LANG,

    REENGAGE_TEMPLATE_NAME,
    REENGAGE_TEMPLATE_LANG,

    // ✅ NEW
    DRIVE_FOLDER_ID,

    SPREADSHEET_ID,
    SHEET_NAME,
    SAVE_RANGE,

    // ✅ NEW (optional)
    DNC_SHEET_ID,
    DNC_SHEET_NAME,
    DNC_REFRESH_SECONDS: Number(DNC_REFRESH_SECONDS || 0),

    BCAST_LOG_SHEET_NAME,
    BCAST_RECIPIENTS_SHEET_NAME,

    GOOGLE_KEYFILE,

    REDIS_URL,
    BROADCAST_RPS: Number(BROADCAST_RPS),
    BROADCAST_CONCURRENCY: Number(BROADCAST_CONCURRENCY),
    BROADCAST_MAX_RETRIES: Number(BROADCAST_MAX_RETRIES),

    FRONTEND_BASIC_USER,
    FRONTEND_BASIC_PASS,
  };
}

module.exports = { loadEnv };
