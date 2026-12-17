import type { PoolConfig } from "pg";

/** Connection options shared by the app and the standalone scripts. */
export function connectionOptions(source: {
  DATABASE_URL: string;
  DATABASE_SSL: "verify" | "no-verify" | "disable";
  DATABASE_CA_CERT?: string | undefined;
}): PoolConfig {
  const ssl =
    source.DATABASE_SSL === "disable"
      ? false
      : {
          rejectUnauthorized: source.DATABASE_SSL === "verify",
          // Hosting dashboards often store newlines as a literal \n.
          ...(source.DATABASE_CA_CERT ? { ca: source.DATABASE_CA_CERT.replace(/\\n/g, "\n") } : {}),
        };
  return { connectionString: source.DATABASE_URL, ssl };
}
