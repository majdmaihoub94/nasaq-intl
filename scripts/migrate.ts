/**
 * Applies supabase/migrations in order. Records versions in the same table as
 * the Supabase CLI, so `supabase migration list` agrees with this script.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { connectionOptions } from "../src/server/db/connection";

export async function migrate(options: pg.ClientConfig, directory = path.resolve("supabase/migrations"), print = console.log) {
  const client = new pg.Client(options);
  await client.connect();
  try {
    // One migrator at a time, for overlapping deploys.
    await client.query("select pg_advisory_lock(7261001)");
    await client.query(`
      create schema if not exists supabase_migrations;
      create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
    `);
    const { rows } = await client.query<{ version: string }>("select version from supabase_migrations.schema_migrations");
    const applied = new Set(rows.map((r) => r.version));
    const files = (await readdir(directory)).filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort();
    let count = 0;
    for (const file of files) {
      const version = file.slice(0, 14);
      if (applied.has(version)) continue;
      const body = await readFile(path.join(directory, file), "utf8");
      await client.query("begin");
      try {
        await client.query(body);
        await client.query("insert into supabase_migrations.schema_migrations (version, statements, name) values ($1, $2, $3)", [
          version, [body], file.slice(15, -4),
        ]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw new Error(`Migration ${file} failed and was rolled back: ${(error as Error).message}`, { cause: error });
      }
      print(`Applied ${file}`);
      count++;
    }
    print(count ? `${count} migration(s) applied.` : "Database is up to date.");
    return count;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required.");
    process.exit(1);
  }
  const ssl = process.env.DATABASE_SSL ?? "verify";
  if (ssl !== "verify" && ssl !== "no-verify" && ssl !== "disable") {
    console.error("DATABASE_SSL must be verify, no-verify or disable.");
    process.exit(1);
  }
  migrate(connectionOptions({ DATABASE_URL: url, DATABASE_SSL: ssl, DATABASE_CA_CERT: process.env.DATABASE_CA_CERT })).catch((error: Error) => {
    console.error(error.message);
    process.exit(1);
  });
}
