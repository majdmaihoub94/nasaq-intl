import type { TestProject } from "vitest/node";
import { startPostgres, startRedis, temporaryDataDir } from "../support/local-services";

declare module "vitest" {
  interface ProvidedContext { databaseUrl: string; superuserUrl: string; redisUrl: string }
}

/** Real PostgreSQL and Redis. Nothing in the database layer is mocked. */
export default async function setup(project: TestProject) {
  const postgres = await startPostgres({ dataDir: await temporaryDataDir("test-postgres") });
  const redis = await startRedis();
  project.provide("databaseUrl", postgres.url);
  project.provide("superuserUrl", postgres.superuser);
  project.provide("redisUrl", redis.url);
  return async () => {
    await redis.stop();
    await postgres.stop();
  };
}

