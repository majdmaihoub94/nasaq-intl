import { confirmLink } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "@/components/app/form";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Continue");

/** Asks for a click because mail scanners open links, which would use up a one-time token. */
export default async function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  const { token_hash, type } = await searchParams;
  const invite = type === "invite";
  const t = await getT();
  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">{invite ? t("Accept your invitation") : t("Reset your password")}</h1>
      <p className="mb-4 text-muted-foreground">{t("Continue to choose your password.")}</p>
      <ActionForm action={confirmLink}>
        <input type="hidden" name="token" value={typeof token_hash === "string" ? token_hash : ""} />
        <input type="hidden" name="type" value={typeof type === "string" ? type : ""} />
        <SubmitButton pendingText={t("Checking…")} className="w-full">{t("Continue")}</SubmitButton>
      </ActionForm>
    </>
  );
}
