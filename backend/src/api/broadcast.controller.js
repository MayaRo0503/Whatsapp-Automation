/**
 * /api/broadcast endpoints: create + (later) status/report endpoints
 */
const express = require("express");
const router = express.Router();
const { createCampaign } = require("../services/broadcast.service");
const { campaignIdExists } = require("../services/sheets.service"); // ✅

// Simple ID validator (safe characters only)
function isValidCampaignId(s) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/.test(String(s || ""));
}

// Quick availability check for frontend UX
router.get("/campaign/validate", async (req, res) => {
  try {
    const campaignId = (req.query.campaignId || "").trim();
    if (!campaignId) {
      return res.status(400).json({ error: "campaignId is required" });
    }
    if (!isValidCampaignId(campaignId)) {
      return res.status(400).json({
        error:
          "Invalid campaignId format. Use 3-64 chars: letters, digits, dot, hyphen, underscore; start with letter/digit.",
      });
    }
    const exists = await campaignIdExists(campaignId);
    return res.status(200).json({ ok: true, campaignId, exists });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// Create broadcast (dryRun or real)
router.post("/broadcast", async (req, res) => {
  try {
    const {
      mode, // 'template' | 'free_text'
      dryRun = true,
      templateName,
      templateLang,
      templateParams,
      messageText,
      segment = {},
      campaignId, // ✅ optional: user-provided ID
      rejectIfExists = true, // ✅ backend guard for reuse
    } = req.body || {};

    if (!mode) return res.status(400).json({ error: "mode is required" });
    if (mode === "template" && !templateName) {
      return res
        .status(400)
        .json({ error: "templateName is required for template mode" });
    }
    if (mode === "free_text" && !messageText) {
      return res
        .status(400)
        .json({ error: "messageText is required for free_text mode" });
    }

    // Validate campaignId format (if provided)
    if (campaignId && !isValidCampaignId(campaignId)) {
      return res.status(400).json({
        error:
          "Invalid campaignId format. Use 3-64 chars: letters, digits, dot, hyphen, underscore; start with letter/digit.",
      });
    }

    // If provided and rejectIfExists=true, pre-check uniqueness
    if (campaignId && rejectIfExists) {
      if (await campaignIdExists(campaignId)) {
        return res.status(409).json({
          error: "campaignId already exists",
          code: "CAMPAIGN_ID_EXISTS",
          campaignId,
        });
      }
    }

    // Optional validation for dynamic_event_template (kept as before)
    if (mode === "template" && templateName === "dynamic_event_template") {
      const p = templateParams || {};
      const missing = [];
      const pick = (...v) => v.find((x) => String(x ?? "").trim() !== "");
      const title = pick(p.title, p.event, p.eventName, p.name);
      if (!title) missing.push("title (or event/eventName/name)");
      if (!String(p.date || "").trim()) missing.push("date");
      if (!String(p.time || p.hour || "").trim()) missing.push("time");
      if (!String(p.link || p.url || "").trim()) missing.push("link");
      if (!String(p.point1 || p.bullet1 || p.line1 || "").trim())
        missing.push("point1");
      if (!String(p.point2 || p.bullet2 || p.line2 || "").trim())
        missing.push("point2");
      if (!String(p.point3 || p.bullet3 || p.line3 || "").trim())
        missing.push("point3");
      if (missing.length) {
        return res.status(400).json({
          error: `dynamic_event_template is missing required params: ${missing.join(
            ", "
          )}`,
        });
      }
    }

    const result = await createCampaign({
      mode,
      segment,
      dryRun,
      templateName,
      templateLang,
      templateParams,
      messageText,
      campaignId, // ✅ pass through
      // rejectIfExists handled here; service re-checks again for atomicity
    });

    return res.status(200).json(result);
  } catch (e) {
    // Map atomic service-level duplicate to 409
    if (e && e.message === "CAMPAIGN_ID_EXISTS") {
      return res.status(409).json({
        error: "campaignId already exists (atomic check)",
        code: "CAMPAIGN_ID_EXISTS",
      });
    }
    return res.status(500).json({ error: e.message });
  }
});

module.exports = router;
