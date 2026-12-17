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

/** Finds an existing sign-in account or sends an invitation email. */
export async function findOrInviteUser(email: string): Promise<{ userId: string; confirmed: boolean }> {
  const e = env();
  const admin = createClient(e.SUPABASE_URL!, e.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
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
