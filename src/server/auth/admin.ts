import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { env } from "@/server/env";
import { AppError } from "@/server/errors";
import { log } from "@/server/log";

/** The same rule wherever a password is chosen. Supabase stops reading after 72 bytes. */
export const passwordRule = z.string().min(12, "Use at least 12 characters").max(72, "Use at most 72 characters");

export function accountsProblem(): string | null {
  const e = env();
  if (!e.SUPABASE_URL || !e.SUPABASE_SECRET_KEY) return "Adding members is not configured. Set SUPABASE_SECRET_KEY on the web service.";
  return null;
}

const adminClient = () => createClient(env().SUPABASE_URL!, env().SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

function refuse(error: { status?: number; code?: string } | null, what: string): never {
  if (error?.code === "weak_password") throw new AppError("invalid", "This password is too easy to guess. Choose another.");
  log.error(`${what} failed`, { status: error?.status, code: error?.code });
  throw new AppError("unavailable", "The account could not be saved. Check the Supabase settings and try again.");
}

async function findUser(email: string): Promise<string | null> {
  const { auth } = adminClient();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await auth.admin.listUsers({ page, perPage: 200 });
    if (error) refuse(error, "Account lookup");
    const user = data.users.find((u) => u.email?.toLowerCase() === email);
    if (user) return user.id;
    if (data.users.length < 200) break;
  }
  return null;
}

/**
 * Creates a sign-in account with this password, confirmed at once, so no email
 * is sent. An account that already exists is returned unchanged: the caller
 * decides whether its password may be replaced.
 */
export async function createAccount(email: string, password: string): Promise<{ userId: string; existed: boolean }> {
  const { data, error } = await adminClient().auth.admin.createUser({ email, password, email_confirm: true });
  if (data.user) return { userId: data.user.id, existed: false };
  if (error?.code === "email_exists") {
    const userId = await findUser(email);
    if (userId) return { userId, existed: true };
  }
  refuse(error, "Account creation");
}

export async function setAccountPassword(userId: string, password: string): Promise<void> {
  const { error } = await adminClient().auth.admin.updateUserById(userId, { password, email_confirm: true });
  if (error) refuse(error, "Password change");
}
