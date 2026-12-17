import type { Metadata } from "next";
import { confirmLink } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "@/components/app/form";

export const metadata: Metadata = { title: "Continue" };

/** Asks for a click because mail scanners open links, which would use up a one-time token. */
export default async function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  const { token_hash, type } = await searchParams;
  const invite = type === "invite";
  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">{invite ? "Accept your invitation" : "Reset your password"}</h1>
      <p className="mb-4 text-muted-foreground">Continue to choose your password.</p>
      <ActionForm action={confirmLink}>
        <input type="hidden" name="token" value={typeof token_hash === "string" ? token_hash : ""} />
        <input type="hidden" name="type" value={typeof type === "string" ? type : ""} />
        <SubmitButton pendingText="Checking…" className="w-full">Continue</SubmitButton>
      </ActionForm>
    </>
  );
}
