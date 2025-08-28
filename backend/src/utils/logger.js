/**
 * Tiny logger wrapper for consistent formatting.
 */
const logger = {
  info: (...args) => console.log("[INFO]", ...args),
  warn: (...args) => console.warn("[WARN]", ...args),
  error: (...args) => console.error("[ERR ]", ...args),
  debug: (...args) =>
    process.env.NODE_ENV === "development" && console.log("[DBG ]", ...args),
};

module.exports = { logger };
