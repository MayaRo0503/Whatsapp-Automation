/**
 * WhatsApp Cloud API wrapper (templates + text)
 */
const axios = require("axios");
const { loadEnv } = require("../config/env");
const { normalizeMsisdn } = require("../utils/parsing");
const { logger } = require("../utils/logger");

const env = loadEnv();

function apiUrl(path) {
  // e.g. https://graph.facebook.com/v23.0/{PHONE_NUMBER_ID}/messages
  return `${env.WABA_API_BASE}/${env.WABA_API_VERSION}/${env.WABA_PHONE_NUMBER_ID}/${path}`;
}

/** helper: turn array-of-values into WA "text" parameters */
function toTextParams(arr = []) {
  return arr.map((v) => ({ type: "text", text: String(v ?? "") }));
}

/**
 * Send a template message.
 *
 * `paramsSpec` supports several shapes (backward compatible):
 *  1) Array               -> BODY only (keeps current behavior)
 *  2) { body: [...], header?: string|[...]} -> Build components for header/body
 *  3) { components: [...] } -> Pass-through full components (advanced)
 */
async function sendTemplate(to, templateName, lang, paramsSpec) {
  let components = [];

  // Backward-compat: array -> BODY parameters
  if (Array.isArray(paramsSpec)) {
    components.push({ type: "body", parameters: toTextParams(paramsSpec) });
  } else if (paramsSpec && typeof paramsSpec === "object") {
    // Advanced usages
    if (Array.isArray(paramsSpec.components)) {
      // assume caller prepared full components
      components = paramsSpec.components;
    } else {
      // Structured header/body spec
      if (paramsSpec.header !== undefined) {
        const headerArr = Array.isArray(paramsSpec.header)
          ? paramsSpec.header
          : [paramsSpec.header];
        if (headerArr.length) {
          components.push({
            type: "header",
            parameters: toTextParams(headerArr),
          });
        }
      }
      if (paramsSpec.body !== undefined) {
        const bodyArr = Array.isArray(paramsSpec.body)
          ? paramsSpec.body
          : Object.values(paramsSpec.body || {});
        if (bodyArr.length) {
          components.push({ type: "body", parameters: toTextParams(bodyArr) });
        }
      }
      // (Optional) buttons support can be added here in the future
    }
  }

  const body = {
    messaging_product: "whatsapp",
    to: normalizeMsisdn(to),
    type: "template",
    template: {
      name: templateName,
      language: { code: lang },
      ...(components.length ? { components } : {}),
    },
  };

  const headers = {
    Authorization: `Bearer ${env.WABA_ACCESS_TOKEN}`,
    "Content-Type": "application/json",
  };
  const { data } = await axios.post(apiUrl("messages"), body, { headers });
  logger.info(
    `📤 template(${templateName}) -> ${to} id=${data?.messages?.[0]?.id || "?"}`
  );
  return data?.messages?.[0]?.id || null;
}

async function sendText(to, text) {
  const body = {
    messaging_product: "whatsapp",
    to: normalizeMsisdn(to),
    type: "text",
    text: { body: text },
  };
  const headers = {
    Authorization: `Bearer ${env.WABA_ACCESS_TOKEN}`,
    "Content-Type": "application/json",
  };
  const { data } = await axios.post(apiUrl("messages"), body, { headers });
  logger.info(`📤 text -> ${to} id=${data?.messages?.[0]?.id || "?"}`);
  return data?.messages?.[0]?.id || null;
}

module.exports = {
  sendTemplate,
  sendText,
};
