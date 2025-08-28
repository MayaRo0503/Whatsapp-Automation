/**
 * Broadcast sending queue (BullMQ v5+)
 * - Final DNC gate
 * - Build template components (header/body) per template
 * - Log to Broadcast_Recipients and update YES last_* when rowIndex known
 */

const { makeQueue, makeWorker, makeQueueEvents } = require("./bull");
const { loadEnv } = require("../config/env");
const { sendTemplate, sendText } = require("../services/wa.service");
const {
  logRecipientRow,
  updateYesCell,
  quoteSheetIfNeeded,
} = require("../services/sheets.service");
const { logger } = require("../utils/logger");
const { has: dncHas } = require("../services/dnc.guard");
const { normalizeMsisdn } = require("../utils/parsing");

const env = loadEnv();
const QUEUE_NAME = "broadcast_send";
const SHEET_REF = quoteSheetIfNeeded(env.SHEET_NAME);

// Create queue + events
const queue = makeQueue(QUEUE_NAME);
makeQueueEvents(QUEUE_NAME);

/** helper: first non-empty string from candidates */
function pick(...vals) {
  for (const v of vals) {
    if (String(v ?? "").trim() !== "") return String(v).trim();
  }
  return "";
}

/** Log a "skipped due to DNC" row */
async function logSkippedDueToDnc({ campaign_id, seq, phone, name }) {
  await logRecipientRow([
    campaign_id || "",
    seq || "",
    phone || "",
    name || "",
    "", // message_id (none)
    "SKIPPED", // send_status
    "DNC_BLOCK", // wa_status / reason
    "DNC matched — not sending",
    new Date().toISOString(),
  ]);
}

makeWorker(QUEUE_NAME, async (job) => {
  const { campaign_id, seq, phone, name, mode, payload } = job.data;
  const msisdn = normalizeMsisdn(phone || "");

  // Final safety: DNC
  if (await dncHas(msisdn)) {
    await logSkippedDueToDnc({ campaign_id, seq, phone: msisdn, name });
    if (payload?.yesRowIndex) {
      const row = payload.yesRowIndex;
      try {
        await updateYesCell(`${SHEET_REF}!F${row}`, new Date().toISOString());
        await updateYesCell(`${SHEET_REF}!G${row}`, campaign_id);
        await updateYesCell(`${SHEET_REF}!H${row}`, "SKIPPED");
      } catch (e) {
        logger.warn(
          "Failed updating YES sheet last_* cells for SKIPPED",
          e.message
        );
      }
    }
    return { messageId: null, sendStatus: "SKIPPED" };
  }

  let messageId = null;
  let sendStatus = "SENT";
  let waStatus = "";
  let errorMsg = "";

  try {
    if (mode === "template") {
      let paramsSpec = null;

      // === Template-specific builder: dynamic_event_template ===
      if (payload?.templateName === "dynamic_event_template") {
        const p = payload?.campaign || {};

        // map aliases from frontend
        const title = pick(p.title, p.event, p.eventName, p.name); // {{1}} in header & also body {{1}}
        const date = pick(p.date, p.eventDate);
        const time = pick(p.time, p.hour);
        const link = pick(p.link, p.url);
        const pt1 = pick(p.point1, p.bullet1, p.line1);
        const pt2 = pick(p.point2, p.bullet2, p.line2);
        const pt3 = pick(p.point3, p.bullet3, p.line3);

        // Basic validation (avoid Meta #131008)
        const missing = [];
        if (!title) missing.push("title");
        if (!date) missing.push("date");
        if (!time) missing.push("time");
        if (!link) missing.push("link");
        if (!pt1) missing.push("point1");
        if (!pt2) missing.push("point2");
        if (!pt3) missing.push("point3");

        if (missing.length) {
          throw new Error(
            `dynamic_event_template missing required params: ${missing.join(
              ", "
            )}`
          );
        }

        // WA components:
        // HEADER:  {{1}} = title
        // BODY:    {{1}}=title, {{2}}=date, {{3}}=time, {{4}}=link, {{5}}=pt1, {{6}}=pt2, {{7}}=pt3
        paramsSpec = {
          header: [title],
          body: [title, date, time, link, pt1, pt2, pt3],
        };
      } else {
        // === Generic/default builder (backward compatible) ===
        //  - if paramsArray provided -> use as BODY
        //  - else if campaign supplied with date/link + name -> build [name,date,link] (old promo flow)
        let paramsArray = Array.isArray(payload?.paramsArray)
          ? payload.paramsArray
          : null;

        if (!paramsArray && payload?.campaign) {
          const firstName = (name || "").trim();
          const dateStr = String(payload.campaign?.date ?? "");
          const linkStr = String(payload.campaign?.link ?? "");
          const candidate = [firstName, dateStr, linkStr];
          if (candidate.some((v) => String(v).trim().length > 0)) {
            paramsArray = candidate;
          }
        }

        // paramsSpec stays BODY-only if paramsArray exists, or undefined otherwise
        paramsSpec = paramsArray ?? undefined;
      }

      messageId = await sendTemplate(
        msisdn,
        payload.templateName,
        payload.templateLang,
        paramsSpec
      );
    } else if (mode === "text" || mode === "free_text") {
      messageId = await sendText(msisdn, payload.messageText);
    } else {
      throw new Error(`Unsupported mode: ${mode}`);
    }
  } catch (e) {
    sendStatus = "FAILED";
    errorMsg = e?.response?.data ? JSON.stringify(e.response.data) : e.message;
    logger.error(`Send failed -> ${msisdn}: ${errorMsg}`);
  }

  // Log attempt
  await logRecipientRow([
    campaign_id,
    seq,
    msisdn,
    name || "",
    messageId || "",
    sendStatus,
    waStatus,
    errorMsg || "",
    new Date().toISOString(),
  ]);

  // Update YES last_* if known
  if (payload?.yesRowIndex) {
    const row = payload.yesRowIndex;
    try {
      await updateYesCell(`${SHEET_REF}!F${row}`, new Date().toISOString());
      await updateYesCell(`${SHEET_REF}!G${row}`, campaign_id);
      await updateYesCell(`${SHEET_REF}!H${row}`, sendStatus);
    } catch (e) {
      logger.warn("Failed updating YES sheet last_* cells", e.message);
    }
  }

  return { messageId, sendStatus };
});

/** Add many jobs to queue (unchanged contract) */
async function enqueueBroadcast(campaignId, recipients, jobPayloadBuilder) {
  let seq = 0;
  const jobs = recipients.map((r) => {
    seq += 1;
    return {
      name: `send_${r.phone}`,
      data: {
        campaign_id: campaignId,
        seq,
        phone: r.phone,
        name: r.name,
        mode: jobPayloadBuilder.mode,
        payload: { ...jobPayloadBuilder.payload, yesRowIndex: r.rowIndex },
      },
    };
  });
  await queue.addBulk(jobs);
  return jobs.length;
}

module.exports = { enqueueBroadcast };
