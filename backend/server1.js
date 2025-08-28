/**
 * App bootstrap: Express + routes + basic auth + CORS
 * Wires controllers and starts the HTTP server.
 */
require("dotenv").config();
const express = require("express");
const basicAuth = require("express-basic-auth");
const cors = require("cors");
const { loadEnv } = require("./src/config/env");
const { logger } = require("./src/utils/logger");
const { init: initDncGuard } = require("./src/services/dnc.guard");

// Load & validate env
const env = loadEnv();

const app = express();
app.use(express.json());
app.use(cors({ origin: true, credentials: true }));

(async () => {
  try {
    await initDncGuard(); // Seed Redis from DNC sheet + start optional refresh
  } catch (e) {
    console.warn("[DNC] Init failed:", e.message);
  }
})();
// Basic auth for all /api/* endpoints (not for /webhook)
app.use(
  "/api",
  basicAuth({
    users: { [env.FRONTEND_BASIC_USER]: env.FRONTEND_BASIC_PASS },
    challenge: true,
  })
);
// Controllers
app.use("/api", require("./src/api/health.controller"));
app.use("/api", require("./src/api/broadcast.controller"));
app.use("/api", require("./src/api/optin.controller")); // ✅ NEW
app.use("/", require("./src/api/webhook.controller")); // /webhook verify+receive

app.get("/", (_req, res) => res.send("OK"));

// Start server
app.listen(env.PORT, () => {
  logger.info(`🚀 Backend listening on :${env.PORT}`);
});
