/**
 * Creates the organisation and invites its first admin.
 *   npm run admin:bootstrap -- --org "Nasaq Solutions" --email you@example.com
 * Add --link to print a private one-time link instead of sending an email.
 * Running it again with --link gives an existing member a new link.
 */
import { parseArgs } from "node:util";
import { createAccessLink, findOrInviteUser, invitationProblem } from "@/server/auth/admin";
import { closeDatabase, withSystem } from "@/server/db/client";
import { createOrganisation } from "@/server/services/setup";

const { values } = parseArgs({ options: { org: { type: "string" }, email: { type: "string" }, link: { type: "boolean", default: false } } });
const printLink = (url: string) => console.log(`\nOpen this link to set your password. It works once. Do not share it.\n\n${url}\n`);
try {
  const org = values.org?.trim();
  const email = values.email?.trim().toLowerCase();
  if (!org || !email) throw new Error('Usage: npm run admin:bootstrap -- --org "Company name" --email admin@example.com [--link]');
  const problem = invitationProblem();
  if (problem) throw new Error(problem);
  // Checked first, so a second run does not send another email.
  const exists = await withSystem((tx) => tx.selectFrom("organisations").select("id").where("name", "=", org).executeTakeFirst());
  if (exists) {
    const member = await withSystem((tx) => tx.selectFrom("organisation_members as m").innerJoin("profiles as p", "p.id", "m.user_id").select("m.status")
      .where("m.organisation_id", "=", exists.id).where("p.email", "=", email).executeTakeFirst());
    if (!values.link || !member || member.status === "deactivated") throw new Error(`An organisation named "${org}" already exists. Invite people from Settings instead.`);
    printLink((await createAccessLink(email)).url);
  } else {
    const link = values.link ? await createAccessLink(email) : null;
    const { userId, confirmed } = link ?? (await findOrInviteUser(email));
    await withSystem((tx) => createOrganisation(tx, { name: org, admin: { userId, email, active: confirmed } }));
    console.log(link ? `Created "${org}".` : confirmed ? `Created "${org}". Sign in as ${email}.` : `Created "${org}" and sent an invitation to ${email}.`);
    if (link) printLink(link.url);
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
