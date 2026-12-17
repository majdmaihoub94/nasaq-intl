import { Kysely, PostgresDialect, sql, type Transaction } from "kysely";
import { Pool, types } from "pg";
import { env } from "@/server/env";
import { log } from "@/server/log";
import { connectionOptions } from "./connection";
import type { DB } from "./types";

// bigint counts and numeric credits are well inside double precision here.
types.setTypeParser(types.builtins.INT8, Number);
types.setTypeParser(types.builtins.NUMERIC, Number);

export type Tx = Transaction<DB>;

const store = globalThis as unknown as { __nasaqDb?: Kysely<DB> };

function db(): Kysely<DB> {
  if (!store.__nasaqDb) {
    const pool = new Pool({
      ...connectionOptions(env()),
      max: env().DATABASE_POOL_MAX,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    pool.on("error", (error) => log.error("Idle database connection failed", { error }));
    store.__nasaqDb = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
  }
  return store.__nasaqDb;
}

/**
 * Runs as the signed-in user with Row Level Security applied. SET LOCAL ends
 * with the transaction, so pooled connections never carry another user's context.
 */
export function withUser<T>(context: { userId: string; organisationId: string }, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db()
    .transaction()
    .execute(async (tx) => {
      await sql`select set_config('app.user_id', ${context.userId}, true), set_config('app.org_id', ${context.organisationId}, true)`.execute(tx);
      await sql`set local role nasaq_app`.execute(tx);
      return fn(tx);
    });
}

/**
 * Bypasses Row Level Security. For the worker, scripts and member
 * administration only. Every query must filter by organisation_id.
 */
export function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db().transaction().execute(fn);
}

export async function pingDatabase(): Promise<void> {
  await sql`select 1`.execute(db());
}

export async function closeDatabase(): Promise<void> {
  await store.__nasaqDb?.destroy();
  delete store.__nasaqDb;
}
