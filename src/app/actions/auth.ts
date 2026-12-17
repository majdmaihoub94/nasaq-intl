"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { limit } from "@/server/auth/rate-limit";
import { activateMemberships, getUserId } from "@/server/auth/session";
import { authClient } from "@/server/auth/supabase";
import { env } from "@/server/env";
import { AppError } from "@/server/errors";
import { log } from "@/server/log";
import { attempt, text } from "./run";

const email = z.email("Enter a valid email address").transform((v) => v.toLowerCase());

/** Railway's edge sets the last hop, so the left-most value cannot be trusted alone. */
async function clientAddress() {
  const h = await headers();
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "unknown";
}

/** Only paths on this site. "//host" and "/\host" would leave it. */
function safePath(value: string): string {
  return /^\/(?![/\\])[^\s]*$/.test(value) ? value : "/today";
}

export async function signIn(form: FormData) {
  return attempt(async () => {
    const input = z.object({ email, password: z.string().min(1, "Enter your password") }).parse({ email: text(form, "email").trim(), password: text(form, "password") });
    await limit("sign-in-address", await clientAddress(), 20);
    await limit("sign-in-email", input.email, 8);
    const { error } = await (await authClient()).auth.signInWithPassword(input);
    if (error) {
      if (error.status === 429) throw new AppError("conflict", "Too many attempts. Wait a minute and try again.");
      if (!error.status || error.status >= 500) {
        log.error("Sign-in service failed", { status: error.status, code: error.code });
        throw new AppError("unavailable", "The sign-in service is not responding. Try again shortly.");
      }
      throw new AppError("invalid", "The email or password is not correct.");
    }
    return { redirectTo: safePath(text(form, "next")) };
  });
}

export async function requestPasswordReset(form: FormData) {
  return attempt(async () => {
    const address = email.parse(text(form, "email").trim());
    await limit("reset", await clientAddress(), 5);
    const base = env().APP_URL;
    if (!base) throw new AppError("unavailable", "Password reset is not configured. Ask an administrator to set APP_URL.");
    const { error } = await (await authClient()).auth.resetPasswordForEmail(address, { redirectTo: new URL("/auth/confirm", base).toString() });
    // The page says the same thing either way, so it does not reveal who has an account.
    if (error) log.warn("Password reset request failed", { status: error.status, code: error.code });
  });
}

export async function confirmLink(form: FormData) {
  return attempt(async () => {
    const link = z.object({ token: z.string().min(10).max(500), type: z.enum(["invite", "recovery"]) }).safeParse({ token: text(form, "token"), type: text(form, "type") });
    if (!link.success) throw new AppError("invalid", "This link is not complete. Open it again from the email.");
    const { error } = await (await authClient()).auth.verifyOtp({ token_hash: link.data.token, type: link.data.type });
    if (error) throw new AppError("invalid", link.data.type === "invite" ? "This invitation has expired or was already used. Ask an administrator for a new one." : "This link has expired or was already used. Request a new one.");
    return { redirectTo: "/set-password" };
  });
}

export async function setPassword(form: FormData) {
  return attempt(async () => {
    const input = z.object({
      fullName: z.string().trim().min(2, "Enter your name").max(120),
      password: z.string().min(12, "Use at least 12 characters").max(72, "Use at most 72 characters"),
    }).parse({ fullName: text(form, "fullName"), password: text(form, "password") });
    const userId = await getUserId();
    if (!userId) throw new AppError("forbidden", "Your link has expired. Open it again from the email.");
    const { error } = await (await authClient()).auth.updateUser({ password: input.password });
    if (error && error.code !== "same_password") throw new AppError("invalid", error.code === "weak_password" ? "This password is too easy to guess. Choose another." : "The password could not be saved. Open the link in the email again.");
    await activateMemberships(userId, input.fullName);
    return { redirectTo: "/today" };
  });
}

export async function signOut() {
  await (await authClient()).auth.signOut({ scope: "local" });
  redirect("/login");
}
