/** Real PostgreSQL and Redis processes for tests and Docker-free development. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { migrate } from "../../scripts/migrate";

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (address && typeof address === "object" ? resolve(address.port) : reject(new Error("No port"))));
    });
  });
}

export async function startPostgres(options: { port?: number; dataDir: string; persistent?: boolean }) {
  const port = options.port ?? (await freePort());
  const fresh = !existsSync(path.join(options.dataDir, "PG_VERSION"));
  const server = new EmbeddedPostgres({
    databaseDir: options.dataDir, user: "postgres", password: "postgres", port,
    persistent: options.persistent ?? false, onLog() {}, onError() {},
    // Like Supabase. With plain C, pg_trgm ignores Arabic letters.
    initdbFlags: ["--encoding=UTF8", "--locale=C.UTF-8"],
  });
  if (fresh) await server.initialise();
  await server.start();
  const superuser = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`;
  if (fresh) await prepareSupabaseShape(superuser);
  // Same privileges as the `postgres` role on Supabase: not a superuser.
  const url = `postgresql://nasaq_owner:owner@127.0.0.1:${port}/postgres`;
  await migrate({ connectionString: url }, path.resolve("supabase/migrations"), () => {});
  return { url, superuser, port, stop: () => server.stop() };
}

/** The parts of a Supabase database the migrations depend on. */
async function prepareSupabaseShape(superuser: string) {
  const client = new pg.Client({ connectionString: superuser });
  await client.connect();
  await client.query(`
    create role anon nologin;
    create role authenticated nologin;
    create role nasaq_owner login password 'owner' createrole bypassrls;
    grant all on database postgres to nasaq_owner;
    alter schema public owner to nasaq_owner;
    grant usage on schema public to anon, authenticated;
    create schema auth authorization nasaq_owner;
    set role nasaq_owner;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
  `);
  await client.end();
}

export async function startRedis(options: { port?: number } = {}) {
  const port = options.port ?? (await freePort());
  const binary = [process.env.REDIS_SERVER_BIN, path.resolve(".local/bin/redis-server")].find((p) => p && existsSync(p)) ?? "redis-server";
  const child = spawn(binary, ["--port", String(port), "--bind", "127.0.0.1", "--save", "", "--appendonly", "no", "--maxmemory-policy", "noeviction"], { stdio: ["ignore", "pipe", "pipe"] });
  await new Promise<void>((resolve, reject) => {
    child.once("error", () => reject(new Error("redis-server not found. Install Redis or run `npm run dev:redis-build`.")));
    child.once("exit", (code) => reject(new Error(`redis-server exited with code ${code}`)));
    child.stdout.on("data", (d: Buffer) => d.toString().includes("Ready to accept connections") && resolve());
  });
  return {
    url: `redis://127.0.0.1:${port}`, port,
    stop: () => new Promise<void>((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.removeAllListeners("exit");
      child.once("exit", () => resolve());
      child.kill("SIGTERM");
    }),
  };
}

export async function temporaryDataDir(name: string) {
  const dir = path.resolve(".local", name);
  await rm(dir, { recursive: true, force: true });
  await mkdir(path.dirname(dir), { recursive: true });
  return dir;
}
