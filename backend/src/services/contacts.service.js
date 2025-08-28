/**
 * Contacts source: build target list from YES sheet only (Source of Truth).
 * Output: [{ phone, name, rowIndex, last_user_msg_at, last_campaign }]
 */
const { getYesRows } = require("./sheets.service");

async function getApprovedContacts({ within24h = false } = {}) {
  const rows = await getYesRows();
  if (!rows.length) return [];

  // Header indexes (case-insensitive)
  const header = rows[0].map((h) =>
    String(h || "")
      .trim()
      .toLowerCase()
  );
  const idx = {
    phone: header.indexOf("phone"),
    name: header.indexOf("name"),
    answer: header.indexOf("answer"),
    last_user_msg_at: header.indexOf("last_user_msg_at"),
    last_campaign: header.indexOf("last_campaign"), // ✅ NEW
  };

  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r[idx.phone]) continue;
    if (r[idx.answer] !== "YES") continue;

    const phone = String(r[idx.phone]).trim();
    const name = idx.name >= 0 ? String(r[idx.name] || "").trim() : "";
    const lumat =
      idx.last_user_msg_at >= 0
        ? String(r[idx.last_user_msg_at] || "").trim()
        : "";
    const last_campaign =
      idx.last_campaign >= 0 ? String(r[idx.last_campaign] || "").trim() : "";

    if (within24h) {
      // Require last_user_msg_at within last 24h
      if (!lumat) continue;
      const diff = Date.now() - new Date(lumat).getTime();
      if (isNaN(diff) || diff > 24 * 3600 * 1000) continue;
    }

    out.push({
      phone,
      name,
      rowIndex: i + 1, // 1-based (A1)
      last_user_msg_at: lumat,
      last_campaign, // ✅ NEW
    });
  }

  return out;
}

module.exports = { getApprovedContacts };
