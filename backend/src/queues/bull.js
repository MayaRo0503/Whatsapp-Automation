/**
 * BullMQ v5+ queue wiring (no QueueScheduler).
 * - Uses Queue, Worker, QueueEvents
 * - Global Redis connection shared across queue/worker/events
 * - Built-in rate limiter on the queue (RPS) + worker concurrency from .env
 */
const { Queue, Worker, QueueEvents } = require("bullmq");
const IORedis = require("ioredis");
const { loadEnv } = require("../config/env");
const { logger } = require("../utils/logger");

const env = loadEnv();

function resolveRedisUrl() {
  // 1) מכבד משתנה מלא אם הוגדר
  if (env.REDIS_URL && String(env.REDIS_URL).trim()) return env.REDIS_URL;

  // 2) בתוך Docker – השתמש בשם השירות "redis"
  if (
    process.env.DOCKER === "1" ||
    String(process.env.DOCKER).toLowerCase() === "true"
  ) {
    return "redis://redis:6379";
  }

  // 3) ברירת מחדל לוקאלית
  const host = env.REDIS_HOST || "127.0.0.1";
  const port = env.REDIS_PORT || 6379;
  return `redis://${host}:${port}`;
}

const REDIS_URL = resolveRedisUrl();
logger.info(`[BullMQ] Connecting to Redis at ${REDIS_URL}`);

const connection = new IORedis(REDIS_URL, {
  // BullMQ דורש null
  maxRetriesPerRequest: null,
  enableReadyCheck: true,

  // נסיונות התחברות עם backoff קצר כדי לא להציף לוגים
  retryStrategy: (times) => Math.min(times * 200, 2000),

  // במידה ויהיה Redis רפליקציה במצב READONLY – אפשר לנסות להתחבר מחדש
  reconnectOnError: (err) => {
    if (!err || !err.message) return false;
    return err.message.includes("READONLY");
  },
});

/** Create a queue with limiter & sane defaults */
function makeQueue(name, opts = {}) {
  return new Queue(name, {
    connection,
    // Rate limiter: at most BROADCAST_RPS jobs per 1s (queue-level)
    limiter: { max: Math.max(1, env.BROADCAST_RPS), duration: 1000 },
    defaultJobOptions: {
      attempts: env.BROADCAST_MAX_RETRIES,
      backoff: { type: "exponential", delay: 1500 },
      removeOnComplete: { age: 3600, count: 500 }, // keep some history
      removeOnFail: false,
    },
    ...opts,
  });
}

/** Create a worker (processor) with concurrency from .env */
function makeWorker(name, processor, opts = {}) {
  const worker = new Worker(name, processor, {
    connection,
    concurrency: env.BROADCAST_CONCURRENCY,
    ...opts,
  });

  worker.on("completed", (job) => {
    logger.debug(`worker completed: ${name}#${job?.id}`);
  });
  worker.on("failed", (job, err) => {
    logger.warn(`worker failed: ${name}#${job?.id} ${err?.message}`);
  });

  return worker;
}

/** QueueEvents for global lifecycle events (optional but useful) */
function makeQueueEvents(name) {
  const qe = new QueueEvents(name, { connection });
  qe.on("error", (err) =>
    logger.warn(`QueueEvents error: ${name} ${err?.message}`)
  );
  qe.on("waiting", ({ jobId }) => logger.debug(`waiting ${name}#${jobId}`));
  qe.on("active", ({ jobId }) => logger.debug(`active ${name}#${jobId}`));
  qe.on("stalled", ({ jobId }) => logger.warn(`stalled ${name}#${jobId}`));
  qe.on("completed", ({ jobId }) => logger.debug(`completed ${name}#${jobId}`));
  qe.on("failed", ({ jobId, failedReason }) =>
    logger.warn(`failed ${name}#${jobId} ${failedReason}`)
  );
  return qe;
}

module.exports = { makeQueue, makeWorker, makeQueueEvents };
