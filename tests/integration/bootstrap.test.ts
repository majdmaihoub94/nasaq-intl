import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { withSystem } from "@/server/db/client";
import { SECRET_KEY, startAuthStub } from "../support/auth-stub";
import { closeServices, useServices } from "./helpers";

const port = 54399;
const org = `Bootstrap ${randomUUID().slice(0, 8)}`;
const email = `${randomUUID().slice(0, 8)}@example.test`;
let auth: Awaited<ReturnType<typeof startAuthStub>>;

beforeAll(async () => {
  useServices();
  auth = await startAuthStub({ port, users: [], onUser: async (u) => {
    await withSystem((tx) => sql`insert into auth.users (id, email) values (${u.id}, ${u.email}) on conflict do nothing`.execute(tx));
  } });
});
afterAll(async () => {
  await auth.stop();
  await closeServices();
});

const run = (...args: string[]) => promisify(execFile)("npx", ["tsx", "scripts/bootstrap-admin.ts", ...args], {
  env: { ...process.env, DATABASE_URL: inject("databaseUrl"), SUPABASE_URL: auth.url, SUPABASE_PUBLISHABLE_KEY: "x", SUPABASE_SECRET_KEY: SECRET_KEY },
});
const signIn = async (password: string) => (await fetch(`${auth.url}/auth/v1/token?grant_type=password`, { method: "POST", body: JSON.stringify({ email, password }) })).json() as Promise<{ access_token?: string }>;
const passwordIn = (out: string) => out.trim().split("\n").at(-1)!.trim();

test("the first admin gets a password at once, and a lost one is replaced", async () => {
  const first = passwordIn((await run("--org", org, "--email", email, "--name", "First Admin")).stdout);
  expect(first.length).toBeGreaterThanOrEqual(12);
  expect((await signIn(first)).access_token).toBeTruthy();
  const members = await withSystem((tx) => tx.selectFrom("organisation_members as m").innerJoin("organisations as o", "o.id", "m.organisation_id").innerJoin("profiles as p", "p.id", "m.user_id")
    .select(["m.role", "m.status", "p.full_name"]).where("o.name", "=", org).execute());
  expect(members).toEqual([{ role: "admin", status: "active", full_name: "First Admin" }]);

  const second = passwordIn((await run("--org", org, "--email", email)).stdout);
  expect(second).not.toBe(first);
  expect((await signIn(first)).access_token).toBeFalsy();
  expect((await signIn(second)).access_token).toBeTruthy();

  await expect(run("--org", org, "--email", "stranger@example.test")).rejects.toThrow(/already exists/);
}, 60_000);
