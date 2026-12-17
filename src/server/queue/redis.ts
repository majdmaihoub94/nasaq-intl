import { Redis } from "ioredis";
import { env } from "@/server/env";
import { log } from "@/server/log";

/**
 * Producers fail fast so a page never hangs on Redis; the job row is already
 * saved and the worker's sweep will dispatch it. Workers wait for reconnection.
 */
export function createRedis(role: "producer" | "worker"): Redis {
  const redis = new Redis(env().REDIS_URL, {
    // Railway's private network resolves to IPv6.
    family: 0,
    maxRetriesPerRequest: role === "worker" ? null : 1,
    enableOfflineQueue: role === "worker",
    connectTimeout: 5_000,
    ...(role === "producer" ? { commandTimeout: 3_000, lazyConnect: true } : {}),
    retryStrategy: (times) => Math.min(1000 * 2 ** Math.min(times, 5), 20_000),
  });
  let lastLogged = 0;
  redis.on("error", (error) => {
    if (Date.now() - lastLogged < 30_000) return;
    lastLogged = Date.now();
    log.warn("Redis connection problem", { role, error: error.message });
  });
  return redis;
}

const store = globalThis as unknown as { __nasaqRedis?: Redis };

export async function producerRedis(): Promise<Redis> {
  const redis = (store.__nasaqRedis ??= createRedis("producer"));
  if (redis.status === "wait") await redis.connect();
  // Reconnecting after an outage: allow a moment, then fail fast.
  else if (redis.status !== "ready") {
    await new Promise<void>((resolve, reject) => {
      const done = (error?: Error) => {
        clearTimeout(timer);
        redis.off("ready", ready);
        if (error) reject(error);
        else resolve();
      };
      const ready = () => done();
      const timer = setTimeout(() => done(new Error("Redis is not available")), 1_500);
      redis.once("ready", ready);
    });
  }
  return redis;
}

export async function closeProducerRedis() {
  store.__nasaqRedis?.disconnect();
  delete store.__nasaqRedis;
}

const key = (...parts: string[]) => [env().QUEUE_PREFIX, ...parts].join(":");

/** Fixed one-minute window shared by every worker. Returns milliseconds to wait, or 0 when allowed. */
export async function takeRateSlot(redis: Redis, name: string, perMinute: number): Promise<number> {
  const window = Math.floor(Date.now() / 60_000);
  const bucket = key("rate", name, String(window));
  const [[, count]] = (await redis.multi().incr(bucket).expire(bucket, 120).exec()) as [[Error | null, number]];
  return count <= perMinute ? 0 : (window + 1) * 60_000 - Date.now() + 50;
}

export async function recordWorkerHeartbeat(redis: Redis) {
  await redis.set(key("worker-heartbeat"), Date.now(), "EX", 90);
}

export type WorkerState = "online" | "offline" | "unknown";

/** "unknown" means Redis itself cannot be reached. */
export async function workerState(): Promise<WorkerState> {
  try {
    const redis = await producerRedis();
    return (await redis.exists(key("worker-heartbeat"))) ? "online" : "offline";
  } catch {
    return "unknown";
  }
}
