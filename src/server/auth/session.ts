import { redirect } from "next/navigation";
import { cache } from "react";
import { withSystem } from "@/server/db/client";
import { authClient, authConfigured } from "./supabase";
import type { Actor } from "./permissions";

/** The verified user id, or null. getClaims checks the token signature; the cookie alone proves nothing. */
export const getUserId = cache(async (): Promise<string | null> => {
  if (!authConfigured()) return null;
  const { data } = await (await authClient()).auth.getClaims();
  return data?.claims.sub ?? null;
});

/**
 * The signed-in person and their role, read from the database on every request
 * so that deactivation and role changes apply at once.
 */
export const getActor = cache(async (): Promise<Actor | null> => {
  const userId = await getUserId();
  if (!userId) return null;
  const row = await withSystem((tx) => tx.selectFrom("organisation_members as m").innerJoin("profiles as p", "p.id", "m.user_id")
    .select(["m.organisation_id", "m.role", "p.email", "p.full_name"])
    .where("m.user_id", "=", userId).where("m.status", "=", "active").orderBy("m.created_at").limit(1).executeTakeFirst());
  return row ? { userId, organisationId: row.organisation_id, role: row.role, email: row.email, name: row.full_name } : null;
});

export async function requireActor(): Promise<Actor> {
  const actor = await getActor();
  if (actor) return actor;
  redirect((await getUserId()) ? "/no-access" : "/login");
}

/** Called once an invited person has set a password. */
export async function activateMemberships(userId: string, fullName: string) {
  await withSystem(async (tx) => {
    await tx.updateTable("profiles").set({ full_name: fullName }).where("id", "=", userId).execute();
    await tx.updateTable("organisation_members").set({ status: "active", joined_at: new Date() }).where("user_id", "=", userId).where("status", "=", "invited").execute();
  });
}
