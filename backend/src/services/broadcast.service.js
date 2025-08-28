/**
 * Broadcast orchestration:
 * - load approved recipients by segment (YES sheet)
 * - skip duplicates: if recipient.last_campaign === campaign_id -> don't send
 * - filter out DNC (Do-Not-Contact) phones
 * - create campaign id + log head row
 * - enqueue jobs with correct payload model
 * - return a summary (supports dry-run preview)
 */

const crypto = require("crypto");
const { getApprovedContacts } = require("./contacts.service");
const {
  logCampaignHead,
  logRecipientRow,
  campaignIdExists,
} = require("./sheets.service"); // ✅
const { enqueueBroadcast } = require("../queues/broadcast.queue");
const { has: dncHas } = require("./dnc.guard");
const { normalizeMsisdn } = require("../utils/parsing");

/** log skipped duplicate rows for auditing (does not enqueue) */
async function logSkippedDuplicates(campaign_id, duplicates) {
  const now = new Date().toISOString();
  for (const d of duplicates) {
    await logRecipientRow([
      campaign_id,
      "", // seq (not queued)
      normalizeMsisdn(d.phone || ""),
      d.name || "",
      "", // message_id
      "SKIPPED",
      "DUPLICATE",
      "Same campaign_id already in last_campaign",
      now,
    ]);
  }
}

/**
 * Create and (optionally) run a campaign.
 * @param {Object} params
 * @param {"template"|"text"} params.mode
 * @param {Object} [params.segment]
 * @param {boolean} [params.dryRun=false]
 * @param {string} [params.templateName]
 * @param {string} [params.templateLang]
 * @param {Object} [params.templateParams]
 * @param {string} [params.messageText]
 * @param {string} [params.campaignId]  // ✅ optional user-provided id
 */
async function createCampaign({
  mode,
  segment = {},
  dryRun = false,
  templateName,
  templateLang,
  templateParams,
  messageText,
  campaignId, // ✅
}) {
  // 1) Resolve campaign id (use provided or generate new)
  const campaign_id =
    typeof campaignId === "string" && campaignId.trim()
      ? campaignId.trim()
      : `cmp_${crypto.randomBytes(6).toString("hex")}`;

  // 2) ATOMIC: verify the campaign_id is not already used in Broadcast_Log
  if (await campaignIdExists(campaign_id)) {
    // Throw a well-known error string; controller maps to 409
    throw new Error("CAMPAIGN_ID_EXISTS");
  }

  // 3) Load recipients (YES only; can require last_user_msg_at within 24h)
  const recipients = await getApprovedContacts({
    within24h: !!segment.within24h,
  });

  // 4) Skip duplicates: last_campaign === campaign_id
  const dedupCandidates = [];
  const duplicates = [];
  for (const r of recipients) {
    if (String(r.last_campaign || "") === campaign_id) {
      duplicates.push(r);
    } else {
      dedupCandidates.push(r);
    }
  }
  if (duplicates.length) {
    await logSkippedDuplicates(campaign_id, duplicates);
  }

  // 5) Filter out phones that are in DNC (after de-dup)
  const filteredRecipients = [];
  for (const r of dedupCandidates) {
    const p = normalizeMsisdn(r.phone);
    if (!p) continue;
    if (await dncHas(p)) continue;
    filteredRecipients.push({ ...r, phone: p });
  }

  // 6) Log campaign head
  const headRow = [
    campaign_id,
    new Date().toISOString(),
    mode,
    templateName || "",
    templateLang || "",
    (messageText || "").slice(0, 100),
    JSON.stringify(segment || {}),
    filteredRecipients.length, // post duplicate + DNC filters
    dryRun ? "DRY_RUN" : "RUNNING",
  ];
  await logCampaignHead(headRow);

  // 7) Dry-run: return preview and do not enqueue
  if (dryRun) {
    return {
      campaign_id,
      total_targeted: filteredRecipients.length,
      skipped_duplicates: duplicates.length,
      preview_examples: filteredRecipients.slice(0, 3),
      dryRun: true,
    };
  }

  // 8) Build job payload model
  const jobPayloadBuilder =
    mode === "template"
      ? {
          mode,
          payload: {
            templateName,
            templateLang,
            campaign: { ...(templateParams || {}) },
          },
        }
      : {
          mode,
          payload: { messageText },
        };

  // 9) Enqueue only non-duplicate & non-DNC recipients
  const totalQueued = await enqueueBroadcast(
    campaign_id,
    filteredRecipients,
    jobPayloadBuilder
  );

  // 10) Return summary
  return {
    campaign_id,
    total_targeted: filteredRecipients.length,
    skipped_duplicates: duplicates.length,
    total_queued: totalQueued,
    dryRun: false,
  };
}

module.exports = { createCampaign };
