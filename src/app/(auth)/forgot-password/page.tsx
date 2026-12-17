import type { Metadata } from "next";
import Link from "next/link";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Reset password</h1>
      <ResetForm />
      <p className="mt-4 text-muted-foreground"><Link href="/login" className="underline">Back to sign in</Link></p>
    </>
  );
}
