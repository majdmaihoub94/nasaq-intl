import { createClient } from "@supabase/supabase-js";
import { env } from "@/server/env";
import { AppError } from "@/server/errors";
import { log } from "@/server/log";

export function invitationProblem(): string | null {
  const e = env();
  if (!e.SUPABASE_URL || !e.SUPABASE_SECRET_KEY) return "Invitations are not configured. Set SUPABASE_SECRET_KEY on the web service.";
  if (!e.APP_URL) return "Invitations are not configured. Set APP_URL on the web service.";
  return null;
}

const adminClient = () => createClient(env().SUPABASE_URL!, env().SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

/**
 * A one-time link to set a password, for handing over without email. Whoever
 * holds it can sign in as that person, so it is only for the setup script.
 */
export async function createAccessLink(email: string): Promise<{ userId: string; confirmed: boolean; url: string }> {
  const { admin } = adminClient().auth;
  let type: "invite" | "recovery" = "invite";
  let result = await admin.generateLink({ type, email });
  if (result.error?.code === "email_exists") {
    type = "recovery";
    result = await admin.generateLink({ type, email });
  }
  if (result.error) {
    log.error("Access link failed", { status: result.error.status, code: result.error.code });
    throw new AppError("unavailable", "The link could not be created. Check the Supabase settings and try again.");
  }
  const { user, properties } = result.data;
  const url = new URL("/auth/confirm", env().APP_URL!);
  url.search = new URLSearchParams({ token_hash: properties.hashed_token, type }).toString();
  return { userId: user.id, confirmed: Boolean(user.email_confirmed_at), url: url.toString() };
}

/** Finds an existing sign-in account or sends an invitation email. */
export async function findOrInviteUser(email: string): Promise<{ userId: string; confirmed: boolean }> {
  const e = env();
  const admin = adminClient();
  const invited = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: new URL("/auth/confirm", e.APP_URL!).toString() });
  if (invited.data.user) return { userId: invited.data.user.id, confirmed: false };
  if (invited.error?.code === "email_exists") {
    for (let page = 1; page <= 50; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (error) break;
      const user = data.users.find((u) => u.email?.toLowerCase() === email);
      if (user) return { userId: user.id, confirmed: Boolean(user.email_confirmed_at) };
      if (data.users.length < 200) break;
    }
  }
  log.error("Invitation failed", { status: invited.error?.status, code: invited.error?.code });
  throw new AppError("unavailable", invited.error?.status === 429
    ? "Supabase is limiting invitation emails. Try again later, or set up your own SMTP server."
    : "The invitation could not be sent. Check the Supabase settings and try again.");
}
