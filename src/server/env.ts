import { z } from "zod";

if (typeof window !== "undefined") throw new Error("Server environment loaded in the browser");

const optional = z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional());

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    DATABASE_SSL: z.enum(["verify", "no-verify", "disable"]).default("verify"),
    DATABASE_CA_CERT: optional,
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
    REDIS_URL: z.string().min(1, "REDIS_URL is required"),
    QUEUE_PREFIX: z.string().regex(/^[a-z0-9-]+$/).default("nasaq"),
    SUPABASE_URL: optional,
    SUPABASE_PUBLISHABLE_KEY: optional,
    SUPABASE_SECRET_KEY: optional,
    APP_URL: z.preprocess((v) => (v === "" ? undefined : v), z.url().optional()),
    TAVILY_API_KEY: optional,
    TAVILY_PROJECT: optional,
    /** Points the adapter at a local stub. Accepted for localhost only. */
    TAVILY_API_URL: z.preprocess((v) => (v === "" ? undefined : v), z.url().default("https://api.tavily.com")),
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(2),
    PORT: z.coerce.number().int().default(3001),
  })
  .superRefine((env, ctx) => {
    const url = new URL(env.TAVILY_API_URL);
    const official = url.protocol === "https:" && url.hostname === "api.tavily.com";
    if (!official && !["localhost", "127.0.0.1"].includes(url.hostname)) {
      ctx.addIssue({ code: "custom", path: ["TAVILY_API_URL"], message: "Must be api.tavily.com, or localhost for tests" });
    }
  });

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Parsed on first use, so `next build` does not need runtime secrets. */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    // Names and reasons only. Values may be secrets.
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration. ${problems}`);
  }
  cached = parsed.data;
  return cached;
}

export function resetEnvForTests() {
  cached = undefined;
}
