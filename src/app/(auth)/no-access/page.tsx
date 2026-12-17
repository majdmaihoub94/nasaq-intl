import { redirect } from "next/navigation";
import { signOut } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { getActor, getUserId } from "@/server/auth/session";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("No access");

export default async function NoAccessPage() {
  if (!(await getUserId())) redirect("/login");
  if (await getActor()) redirect("/today");
  const t = await getT();
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t("You do not have access")}</h1>
      <p className="mt-1 mb-4 text-muted-foreground">{t("You are signed in, but your account is not an active member of an organisation. If you were invited, open the link in your invitation email. Otherwise ask an administrator.")}</p>
      <form action={signOut}><Button variant="outline">{t("Sign out")}</Button></form>
    </>
  );
}
