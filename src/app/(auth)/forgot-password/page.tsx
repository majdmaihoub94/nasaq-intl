import Link from "next/link";
import { ResetForm } from "./reset-form";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Reset password");

export default async function ForgotPasswordPage() {
  const t = await getT();
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">{t("Reset password")}</h1>
      <ResetForm />
      <p className="mt-4 text-muted-foreground"><Link href="/login" className="underline">{t("Back to sign in")}</Link></p>
    </>
  );
}
