import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { getActor, getUserId } from "@/server/auth/session";

export const metadata: Metadata = { title: "No access" };

export default async function NoAccessPage() {
  if (!(await getUserId())) redirect("/login");
  if (await getActor()) redirect("/today");
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">You do not have access</h1>
      <p className="mt-1 mb-4 text-muted-foreground">You are signed in, but your account is not an active member of an organisation. If you were invited, open the link in your invitation email. Otherwise ask an administrator.</p>
      <form action={signOut}><Button variant="outline">Sign out</Button></form>
    </>
  );
}
