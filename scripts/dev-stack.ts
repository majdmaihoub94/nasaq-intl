/**
 * Local PostgreSQL, Redis and a stand-in for Supabase Auth, without Docker.
 *   npm run dev:stack
 * Data stays in .local between runs. There is no stand-in for Tavily: add your
 * own key to .env.local to search.
 */
import { randomUUID } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { closeDatabase, withSystem } from "../src/server/db/client";
import { createOrganisation } from "../src/server/services/setup";
import { LOCAL_PASSWORD, PUBLISHABLE_KEY, SECRET_KEY, startAuthStub, type StubUser } from "../tests/support/auth-stub";
import { startPostgres, startRedis } from "../tests/support/local-services";

const ports = { postgres: 54329, redis: 63790, auth: 54331 };
const file = path.resolve(".local/dev-auth.json");
const postgres = await startPostgres({ port: ports.postgres, dataDir: path.resolve(".local/dev-postgres"), persistent: true });
const redis = await startRedis({ port: ports.redis });

const settings = {
  DATABASE_URL: postgres.url, DATABASE_SSL: "disable", REDIS_URL: redis.url,
  SUPABASE_URL: `http://127.0.0.1:${ports.auth}`, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY, SUPABASE_SECRET_KEY: SECRET_KEY,
  APP_URL: "http://localhost:3000", TAVILY_API_KEY: "",
};
Object.assign(process.env, settings);

const client = new pg.Client({ connectionString: postgres.url });
// PostgreSQL may close first when everything is stopped together.
client.on("error", () => {});
await client.connect();
const addUser = async (u: StubUser) => void (await client.query("insert into auth.users (id, email) values ($1, $2) on conflict (id) do nothing", [u.id, u.email]));
const { rows } = await client.query<{ id: string; email: string }>("select id, email from auth.users order by email");
const users: StubUser[] = rows.map((r) => ({ ...r, password: LOCAL_PASSWORD }));
if (!users.length) {
  const [admin, manager, sales] = ["admin", "manager", "sales"].map((name) => ({ id: randomUUID(), email: `${name}@local.test`, password: LOCAL_PASSWORD })) as [StubUser, StubUser, StubUser];
  users.push(admin, manager, sales);
  for (const u of users) await addUser(u);
  await withSystem(async (tx) => {
    const organisation_id = await createOrganisation(tx, { name: "Nasaq Solutions (local)", admin: { userId: admin.id, email: admin.email, active: true } });
    await tx.insertInto("profiles").values([manager, sales].map((u) => ({ id: u.id, email: u.email }))).execute();
    await tx.insertInto("organisation_members").values([
      { organisation_id, user_id: manager.id, role: "manager", status: "active", joined_at: new Date() },
      { organisation_id, user_id: sales.id, role: "salesperson", status: "active", joined_at: new Date() },
    ]).execute();
  });
}
await closeDatabase();
const auth = await startAuthStub({
  port: ports.auth, users, file, onUser: addUser,
  onMail: (mail) => console.log(`\nEmail to ${mail.to} (${mail.type}): ${settings.APP_URL}${mail.path}\n`),
});

const envFile = path.resolve(".env.local");
if (existsSync(envFile)) console.log(".env.local already exists, so it was not changed.");
else {
  writeFileSync(envFile, `# Written by npm run dev:stack\n${Object.entries(settings).map(([k, v]) => `${k}=${v}`).join("\n")}\n`, { mode: 0o600 });
  console.log("Wrote .env.local.");
}
console.log("PostgreSQL, Redis and local sign-in are running.");
console.log("Accounts: admin@local.test, manager@local.test, sales@local.test. The password is LOCAL_PASSWORD in tests/support/auth-stub.ts.");
console.log("Next: npm run dev, and npm run dev:worker in another terminal. Ctrl+C stops this.");

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  await client.end();
  await auth.stop();
  await redis.stop();
  await postgres.stop();
  process.exit(0);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
