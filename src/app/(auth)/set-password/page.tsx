import { redirect } from "next/navigation";
import { getActor, getUserId } from "@/server/auth/session";
import { PasswordForm } from "../forms";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Choose a password");

export default async function SetPasswordPage() {
  if (!(await getUserId())) redirect("/login");
  const actor = await getActor();
  const t = await getT();
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">{t("Choose a password")}</h1>
      <PasswordForm name={actor?.name ?? ""} />
    </>
  );
}
