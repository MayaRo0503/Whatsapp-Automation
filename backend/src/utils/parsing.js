/**
 * Helpers: msisdn normalization + YES/NO extraction
 */
function normalizeMsisdn(s = "") {
  return String(s).replace(/[^\d]/g, "");
}

function isYes(v = "") {
  const t = String(v).trim().toLowerCase();
  return t === "yes" || t === "כן";
}
function isNo(v = "") {
  const t = String(v).trim().toLowerCase();
  return t === "no" || t === "לא";
}

/** Extract YES/NO out of any WA message shape */
function extractAnswerFromMessage(msg = {}) {
  const type = msg.type;

  if (type === "text") {
    const txt = msg.text?.body ?? "";
    if (isYes(txt)) return "YES";
    if (isNo(txt)) return "NO";
  }

  if (type === "button") {
    const payload = msg.button?.payload ?? "";
    const text = msg.button?.text ?? "";
    if (isYes(payload) || isYes(text)) return "YES";
    if (isNo(payload) || isNo(text)) return "NO";
  }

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

  return "";
}

module.exports = { normalizeMsisdn, extractAnswerFromMessage };
