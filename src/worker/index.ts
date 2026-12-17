import { createServer } from "node:http";
import { Worker } from "bullmq";
import { closeDatabase, pingDatabase } from "@/server/db/client";
import { env } from "@/server/env";
import { log } from "@/server/log";
import { QUEUES } from "@/server/queue/definitions";
import { closeQueues } from "@/server/queue/dispatch";
import { closeProducerRedis, createRedis, recordWorkerHeartbeat } from "@/server/queue/redis";
import { campaignHandler } from "./handlers/campaign";
import { importHandler } from "./handlers/import";
import { recalculateHandler } from "./handlers/recalculate";
import { researchHandler } from "./handlers/research";
import { purgeExpiredText, startDueCampaigns, sweepJobs } from "./maintenance";
import { processJob } from "./runner";

async function main() {
  const { WORKER_CONCURRENCY, QUEUE_PREFIX, PORT } = env();
  await pingDatabase();
  const redis = createRedis("worker");
  const shutdown = new AbortController();
  const handlers = { "discovery.campaign": campaignHandler(redis), "discovery.import": importHandler, "research.company": researchHandler(redis), "scoring.recalculate": recalculateHandler };

  const workers = QUEUES.map((name) => {
    const worker = new Worker<{ jobId: string }>(name, (delivery) => processJob(delivery.data.jobId, handlers, shutdown.signal), {
      connection: createRedis("worker"), prefix: QUEUE_PREFIX, concurrency: WORKER_CONCURRENCY,
    });
    worker.on("error", (error) => log.warn("Worker connection problem", { queue: name, error: error.message }));
    worker.on("failed", (delivery, error) => log.error("Delivery failed", { queue: name, deliveryId: delivery?.id, error }));
    return worker;
  });

  /** Runs repeatedly without overlapping itself. One failure does not stop the next turn. */
  const every = (ms: number, name: string, task: () => Promise<unknown>) => {
    let busy = false;
    const turn = async () => {
      if (busy) return;
      busy = true;
      try {
        await task();
      } catch (error) {
        log.error("Scheduled task failed", { task: name, error });
      } finally {
        busy = false;
      }
    };
    void turn();
    return setInterval(turn, ms);
  };
  const timers = [
    every(15_000, "sweep", sweepJobs),
    every(60_000, "campaigns", () => startDueCampaigns()),
    every(6 * 60 * 60_000, "retention", purgeExpiredText),
    every(30_000, "heartbeat", () => recordWorkerHeartbeat(redis)),
  ];

  const health = createServer(async (request, response) => {
    if (request.url !== "/health") return void response.writeHead(404).end();
    try {
      await pingDatabase();
      if (redis.status !== "ready") throw new Error("Redis is not ready");
      response.writeHead(200, { "Content-Type": "application/json" }).end('{"status":"ok"}');
    } catch {
      response.writeHead(503, { "Content-Type": "application/json" }).end('{"status":"unavailable"}');
    }
  }).listen(PORT);

  log.info("Worker started", { queues: QUEUES, concurrency: WORKER_CONCURRENCY, port: PORT });

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info("Worker stopping", { signal });
    setTimeout(() => process.exit(1), 25_000).unref();
    timers.forEach(clearInterval);
    health.close();
    shutdown.abort();
    await Promise.all(workers.map((w) => w.close()));
    await closeQueues();
    await closeProducerRedis();
    redis.disconnect();
    await closeDatabase();
    process.exit(0);
  };
  process.on("SIGTERM", () => void stop("SIGTERM"));
  process.on("SIGINT", () => void stop("SIGINT"));
}

main().catch((error) => {
  log.error("Worker could not start", { error });
  process.exit(1);
});
