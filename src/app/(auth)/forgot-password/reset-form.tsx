"use client";

import { useState } from "react";
import { requestPasswordReset } from "@/app/actions/auth";
import { ActionForm, Field, SubmitButton } from "@/components/app/form";
import { Input } from "@/components/ui/input";

export function ResetForm() {
  const [sent, setSent] = useState(false);
  if (sent) return <p role="status">If this address has an account, a reset link is on its way.</p>;
  return (
    <ActionForm action={requestPasswordReset} onSuccess={() => setSent(true)} className="grid gap-4">
      <Field label="Email" name="email">{(c) => <Input {...c} type="email" autoComplete="username" autoFocus />}</Field>
      <SubmitButton pendingText="Sending…">Send reset link</SubmitButton>
    </ActionForm>
  );
}
