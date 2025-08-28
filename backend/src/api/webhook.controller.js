/**
 * Webhook verify + receive:
 * - YES -> save full row (A:H) when new, or update last_user_msg_at (E) when exists.
 * - NO / unsubscribe keywords -> remove from YES + (optional) append to DNC.
 * - Always try to capture a human-friendly name:
 *   1) from WA profile (value.contacts[0].profile.name)
 *   2) fallback to name in YES by phone
 */
const express = require("express");
const router = express.Router();
const { loadEnv } = require("../config/env");
const { logger } = require("../utils/logger");
const {
  normalizeMsisdn,
  extractAnswerFromMessage,
} = require("../utils/parsing");
const {
  quoteSheetIfNeeded,
  saveYesRow,
  findYesRowIndexByPhone,
  findYesNameByPhone,
  updateYesCell,
  removeYesByPhone,
  appendDncRow,
} = require("../services/sheets.service");
const { add: dncAdd } = require("../services/dnc.guard");

const env = loadEnv();
const SHEET_REF = quoteSheetIfNeeded(env.SHEET_NAME);

/** Simple unsubscribe keyword detector (he/en) */
function isUnsubscribeText(msg) {
  try {
    const textBody = msg?.text?.body || "";
    const low = String(textBody).trim().toLowerCase();
    const terms = [
      "הסר",
      "בטל",
      "ביטול",
      "stop",
      "unsubscribe",
      "remove",
      "cancel",
    ];
    return terms.some(
      (w) =>
        low === w ||
        low.includes(` ${w} `) ||
        low.startsWith(w) ||
        low.endsWith(w)
    );
  } catch {
    return false;
  }
}

// --- Verify ---
router.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && token === env.VERIFY_TOKEN) {
    logger.info("✅ Webhook verified");
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// --- Receive ---
router.post("/webhook", async (req, res) => {
  res.sendStatus(200);

  try {
    const entry = req.body.entry?.[0];
    const value = entry?.changes?.[0]?.value;

    // Delivery/read statuses (אפשרות לשלב עדכון טבלת Broadcast_Recipients לפי message_id בהמשך)
    const st = value?.statuses?.[0];
    if (st) {
      logger.info("📦 status:", JSON.stringify(st));
      // TODO (iteration 2): update Broadcast_Recipients by st.id
    }

    // Incoming message
    const msg = value?.messages?.[0];
    if (!msg) return;

    const from = normalizeMsisdn(msg.from);
    const answer = extractAnswerFromMessage(msg);

    // --- Resolve display name ---
    // 1) WA profile name from webhook contacts
    const waProfileName = value?.contacts?.[0]?.profile?.name
      ? String(value.contacts[0].profile.name).trim()
      : "";
    // 2) Existing name in YES (if any)
    const nameFromYes = await findYesNameByPhone(from);
    // 3) Final fallback: empty
    const displayName = waProfileName || nameFromYes || "";

    // --- Unsubscribe keywords ---
    if (!answer && isUnsubscribeText(msg)) {
      logger.info(`🚫 Unsubscribe keyword from ${from}`);
      const removed = await removeYesByPhone(from);

      await appendDncRow({
        phone: from,
        name: displayName,
        reason: "UNSUBSCRIBE",
      });

      // NEW: Add to runtime guard (Redis + memory) to block immediately
      await dncAdd(from);

      if (removed) logger.info(`🗑️ Removed ${from} from YES`);
      return;
    }

    // --- YES flow ---
    if (answer === "YES") {
      const rowIndex = await findYesRowIndexByPhone(from);

      if (rowIndex) {
        // Contact already in YES -> update last_user_msg_at (E)
        try {
          await updateYesCell(
            `${SHEET_REF}!E${rowIndex}`,
            new Date().toISOString()
          );

          // If name cell (B) is empty and we have a displayName -> fill it
          if (!nameFromYes && displayName) {
            await updateYesCell(`${SHEET_REF}!B${rowIndex}`, displayName);
          }

          logger.info(
            `👍 YES (existing) -> updated row ${rowIndex} for ${from}`
          );
        } catch (e) {
          logger.warn(`Failed updating YES row for ${from}: ${e.message}`);
        }
      } else {
        // New consent -> save full row A:H with name (if any)
        await saveYesRow({
          phone: from,
          name: displayName, // 👈 now we store the name
          // other columns handled by saveYesRow defaults
        });
        logger.info(
          `✅ YES (new) -> saved for ${from} with name "${displayName}"`
        );
      }

      return;
    }

    // --- NO flow ---
    if (answer === "NO") {
      logger.info(`NO from ${from}`);
      const removed = await removeYesByPhone(from);

      await appendDncRow({ phone: from, name: displayName, reason: "NO" });

      // NEW: Add to runtime guard (Redis + memory) to block immediately
      await dncAdd(from);

      if (removed) logger.info(`🗑️ Removed ${from} from YES`);
      return;
    }

    // --- Not YES/NO ---
    logger.info(`ℹ️ Not a clear YES/NO from ${from}`);
    // Optional: if contact exists, update last_user_msg_at
    const rowIndex = await findYesRowIndexByPhone(from);
    if (rowIndex) {
      try {
        await updateYesCell(
          `${SHEET_REF}!E${rowIndex}`,
          new Date().toISOString()
        );
      } catch {}
    }
  } catch (e) {
    logger.error("Webhook error:", e?.response?.data || e.message);
  }
});

module.exports = router;
