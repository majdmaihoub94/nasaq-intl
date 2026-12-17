import type { Metadata } from "next";
import Link from "next/link";
import { Notice } from "@/components/app/page";
import { authConfigured } from "@/server/auth/supabase";
import { SignInForm } from "../forms";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  if (!authConfigured()) {
    return <Notice title="Sign-in is not configured">Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, then restart the app.</Notice>;
  }
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Sign in</h1>
      <SignInForm next={typeof next === "string" ? next : ""} />
      <p className="mt-4 text-muted-foreground"><Link href="/forgot-password" className="underline">Forgot your password?</Link></p>
    </>
  );
}
