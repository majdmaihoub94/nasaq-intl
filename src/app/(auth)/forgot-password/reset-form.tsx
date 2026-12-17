"use client";

import { useState } from "react";
import { requestPasswordReset } from "@/app/actions/auth";
import { ActionForm, Field, SubmitButton } from "@/components/app/form";
import { useT } from "@/components/app/i18n";
import { Input } from "@/components/ui/input";

export function ResetForm() {
  const [sent, setSent] = useState(false);
  const t = useT();
  if (sent) return <p role="status">{t("If this address has an account, a reset link is on its way.")}</p>;
  return (
    <ActionForm action={requestPasswordReset} onSuccess={() => setSent(true)} className="grid gap-4">
      <Field label={t("Email")} name="email">{(c) => <Input {...c} type="email" autoComplete="username" autoFocus dir="ltr" />}</Field>
      <SubmitButton pendingText={t("Sending…")}>{t("Send reset link")}</SubmitButton>
    </ActionForm>
  );
}
