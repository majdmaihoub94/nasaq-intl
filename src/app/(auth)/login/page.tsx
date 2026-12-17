import Link from "next/link";
import { Notice } from "@/components/app/page";
import { authConfigured } from "@/server/auth/supabase";
import { SignInForm } from "../forms";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Sign in");

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const t = await getT();
  if (!authConfigured()) {
    return <Notice title={t("Sign-in is not configured")}>{t("Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, then restart the app.")}</Notice>;
  }
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">{t("Sign in")}</h1>
      <SignInForm next={typeof next === "string" ? next : ""} />
      <p className="mt-4 text-muted-foreground"><Link href="/forgot-password" className="underline">{t("Forgot your password?")}</Link></p>
    </>
  );
}
