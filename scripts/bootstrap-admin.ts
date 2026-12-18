/**
 * Creates the organisation and its first admin, who can sign in at once.
 *   npm run admin:bootstrap -- --org "Nasaq Solutions" --email you@example.com --name "Your Name"
 * Prints a generated password once. Running it again for the same admin gives
 * them a new password, for when it is lost.
 */
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { accountsProblem, createAccount, setAccountPassword } from "@/server/auth/admin";
import { closeDatabase, withSystem } from "@/server/db/client";
import { createOrganisation } from "@/server/services/setup";

const { values } = parseArgs({ options: { org: { type: "string" }, email: { type: "string" }, name: { type: "string" } } });
const printPassword = (email: string, password: string) =>
  console.log(`\nSign in as ${email} with this password. It is shown once. Change it after signing in.\n\n${password}\n`);
try {
  const org = values.org?.trim();
  const email = values.email?.trim().toLowerCase();
  if (!org || !email) throw new Error('Usage: npm run admin:bootstrap -- --org "Company name" --email admin@example.com [--name "Full name"]');
  const problem = accountsProblem();
  if (problem) throw new Error(problem);
  const password = randomBytes(12).toString("base64url");
  const exists = await withSystem((tx) => tx.selectFrom("organisations").select("id").where("name", "=", org).executeTakeFirst());
  if (exists) {
    const member = await withSystem((tx) => tx.selectFrom("organisation_members as m").innerJoin("profiles as p", "p.id", "m.user_id").select(["m.id", "m.user_id", "m.status", "m.role"])
      .where("m.organisation_id", "=", exists.id).where("p.email", "=", email).executeTakeFirst());
    if (!member || member.role !== "admin" || member.status === "deactivated") throw new Error(`An organisation named "${org}" already exists. Add people from Settings instead.`);
    await setAccountPassword(member.user_id, password);
    await withSystem((tx) => tx.updateTable("organisation_members").set({ status: "active", joined_at: new Date() }).where("id", "=", member.id).where("status", "=", "invited").execute());
    printPassword(email, password);
  } else {
    const { userId, existed } = await createAccount(email, password);
    if (existed) await setAccountPassword(userId, password);
    await withSystem(async (tx) => {
      await createOrganisation(tx, { name: org, admin: { userId, email, active: true } });
      if (values.name?.trim()) await tx.updateTable("profiles").set({ full_name: values.name.trim() }).where("id", "=", userId).execute();
    });
    console.log(`Created "${org}".`);
    printPassword(email, password);
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
