/**
 * API: Opt-in scan
 * POST /api/optin/scan
 * - dryRun (boolean, default true)
 * - Sends 'opt_in_question' ONLY to contacts not present in YES sheet
 */
const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const { getOptInTargets } = require("../services/optin.service");
const { logCampaignHead } = require("../services/sheets.service");
const { enqueueBroadcast } = require("../queues/broadcast.queue");
const { loadEnv } = require("../config/env");

const env = loadEnv();

router.post("/optin/scan", async (req, res) => {
  try {
    const dryRun =
      typeof req.body?.dryRun === "boolean" ? req.body.dryRun : true;

    // 1) Compute recipients delta (not in YES)
    const recipients = await getOptInTargets();

    // 2) Create a campaign head row (so הכל מתועד ב-Log כמו שצריך)
    const campaign_id = `optin_${crypto.randomBytes(6).toString("hex")}`;
    const headRow = [
      campaign_id,
      new Date().toISOString(),
      "template",
      env.TEMPLATE_NAME,
      env.TEMPLATE_LANG,
      "", // text preview (N/A for template)
      JSON.stringify({ kind: "optin_scan" }),
      recipients.length,
      dryRun ? "DRY_RUN" : "RUNNING",
    ];
    await logCampaignHead(headRow);

    // 3) Preview only?
    if (dryRun) {
      return res.status(200).json({
        campaign_id,
        total_discovered: recipients.length,
        total_already_yes: 0, // אפשר להחזיר גם ספירה אמיתית בעתיד
        total_targeted: recipients.length,
        preview_examples: recipients.slice(0, 3),
        dryRun: true,
      });
    }

    // 4) Enqueue jobs (template = opt_in_question). אין first_name בפרמטרים לתבנית הזו.
    const totalQueued = await enqueueBroadcast(campaign_id, recipients, {
      mode: "template",
      payload: {
        templateName: env.TEMPLATE_NAME, // opt_in_question
        templateLang: env.TEMPLATE_LANG, // he
        // אין campaign-level params כאן
      },
    });

    res.status(200).json({
      campaign_id,
      total_discovered: recipients.length,
      total_targeted: recipients.length,
      total_queued: totalQueued,
      dryRun: false,
    });
  } catch (e) {
    res
      .status(500)
      .json({ error: e?.response?.data || e.message || "optin scan failed" });
  }
});

module.exports = router;
