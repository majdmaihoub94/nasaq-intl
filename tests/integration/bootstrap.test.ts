import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { withSystem } from "@/server/db/client";
import { LOCAL_PASSWORD, SECRET_KEY, startAuthStub } from "../support/auth-stub";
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
  env: { ...process.env, DATABASE_URL: inject("databaseUrl"), SUPABASE_URL: auth.url, SUPABASE_PUBLISHABLE_KEY: "x", SUPABASE_SECRET_KEY: SECRET_KEY, APP_URL: "https://app.example.test" },
});
const post = async (path: string, body: object, method = "POST", token = "") => (await fetch(`${auth.url}/auth/v1/${path}`, { method, body: JSON.stringify(body), headers: { Authorization: `Bearer ${token}` } })).json() as Promise<{ access_token?: string }>;
const linkIn = (out: string) => new URL(/https:\S+/.exec(out)![0]);

test("the first admin can be set up without email, and a lost link replaced", async () => {
  const first = linkIn((await run("--org", org, "--email", email, "--link")).stdout);
  expect(first.origin + first.pathname).toBe("https://app.example.test/auth/confirm");
  expect(first.searchParams.get("type")).toBe("invite");
  const session = await post("verify", { token_hash: first.searchParams.get("token_hash"), type: "invite" });
  await post("user", { password: LOCAL_PASSWORD }, "PUT", session.access_token);

  const second = linkIn((await run("--org", org, "--email", email, "--link")).stdout);
  expect(second.searchParams.get("type")).toBe("recovery");
  const members = await withSystem((tx) => tx.selectFrom("organisation_members as m").innerJoin("organisations as o", "o.id", "m.organisation_id").select("m.role").where("o.name", "=", org).execute());
  expect(members).toEqual([{ role: "admin" }]);

  await expect(run("--org", org, "--email", "stranger@example.test", "--link")).rejects.toThrow(/already exists/);
}, 60_000);
