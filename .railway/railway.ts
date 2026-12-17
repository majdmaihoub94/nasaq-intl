/**
 * Railway infrastructure: web, worker and Redis. PostgreSQL and sign-in are on Supabase.
 *   railway config plan    shows what would change
 *   railway config apply   makes the change
 * preserve() keeps the value set in the Railway dashboard, so no secret is written here.
 */
import { defineRailway, github, preserve, project, redis, service } from "railway/iac";

export default defineRailway(() => {
  const cache = redis("redis");
  const source = github("majdmaihoub94/nasaq-intl", { branch: "main" });
  const shared = {
    NODE_ENV: "production",
    DATABASE_URL: preserve(),
    // Encrypted, but the server's identity is not checked. To check it, set this to
    // "verify", add DATABASE_CA_CERT: preserve(), and set the certificate in the dashboard.
    DATABASE_SSL: "no-verify",
    REDIS_URL: cache.env.REDIS_URL,
    TAVILY_API_KEY: preserve(),
    FIRECRAWL_API_KEY: preserve(),
    ANTHROPIC_API_KEY: preserve(),
    APOLLO_API_KEY: preserve(),
    HUNTER_API_KEY: preserve(),
  };
  const web = service("web", {
    source,
    build: "npm run build",
    // Runs once per release, before the new version receives traffic.
    preDeploy: "npm run db:migrate:deploy",
    start: "npm run start",
    healthcheck: "/api/health",
    healthcheckTimeout: 120,
    env: {
      ...shared,
      DATABASE_POOL_MAX: "10",
      SUPABASE_URL: preserve(),
      SUPABASE_PUBLISHABLE_KEY: preserve(),
      SUPABASE_SECRET_KEY: preserve(),
      APP_URL: preserve(),
    },
  });
  const worker = service("worker", {
    source,
    build: "npm run build:worker",
    start: "npm run start:worker",
    healthcheck: "/health",
    healthcheckTimeout: 120,
    env: {
      ...shared,
      DATABASE_POOL_MAX: "5",
      WORKER_CONCURRENCY: "2",
      PORT: "3001",
      // Time to hand running jobs back before the old version is stopped.
      RAILWAY_DEPLOYMENT_DRAINING_SECONDS: "30",
    },
  });
  return project("nasaq-sales-intelligence", { resources: [cache, web, worker] });
});
