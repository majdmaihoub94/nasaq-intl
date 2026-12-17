/**
 * Creates the organisation and invites its first admin.
 *   npm run admin:bootstrap -- --org "Nasaq Solutions" --email you@example.com
 */
import { parseArgs } from "node:util";
import { findOrInviteUser, invitationProblem } from "@/server/auth/admin";
import { closeDatabase, withSystem } from "@/server/db/client";
import { createOrganisation } from "@/server/services/setup";

const { values } = parseArgs({ options: { org: { type: "string" }, email: { type: "string" } } });
try {
  const org = values.org?.trim();
  const email = values.email?.trim().toLowerCase();
  if (!org || !email) throw new Error('Usage: npm run admin:bootstrap -- --org "Company name" --email admin@example.com');
  const problem = invitationProblem();
  if (problem) throw new Error(problem);
  // Checked first, so a second run does not send another email.
  const exists = await withSystem((tx) => tx.selectFrom("organisations").select("id").where("name", "=", org).executeTakeFirst());
  if (exists) throw new Error(`An organisation named "${org}" already exists. Invite people from Settings instead.`);
  const { userId, confirmed } = await findOrInviteUser(email);
  await withSystem((tx) => createOrganisation(tx, { name: org, admin: { userId, email, active: confirmed } }));
  console.log(confirmed ? `Created "${org}". Sign in as ${email}.` : `Created "${org}" and sent an invitation to ${email}.`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
