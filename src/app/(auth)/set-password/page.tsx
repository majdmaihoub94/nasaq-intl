import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActor, getUserId } from "@/server/auth/session";
import { PasswordForm } from "../forms";

export const metadata: Metadata = { title: "Choose a password" };

export default async function SetPasswordPage() {
  if (!(await getUserId())) redirect("/login");
  const actor = await getActor();
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Choose a password</h1>
      <PasswordForm name={actor?.name ?? ""} />
    </>
  );
}
