"use client";

import { setPassword, signIn } from "@/app/actions/auth";
import { ActionForm, Field, SubmitButton } from "@/components/app/form";
import { useT } from "@/components/app/i18n";
import { Input } from "@/components/ui/input";

export function SignInForm({ next }: { next: string }) {
  const t = useT();
  return (
    <ActionForm action={signIn} className="grid gap-4">
      <input type="hidden" name="next" value={next} />
      <Field label={t("Email")} name="email">{(c) => <Input {...c} type="email" autoComplete="username" autoFocus dir="ltr" />}</Field>
      <Field label={t("Password")} name="password">{(c) => <Input {...c} type="password" autoComplete="current-password" dir="ltr" />}</Field>
      <SubmitButton pendingText={t("Signing in…")}>{t("Sign in")}</SubmitButton>
    </ActionForm>
  );
}

export function PasswordForm({ name }: { name: string }) {
  const t = useT();
  return (
    <ActionForm action={setPassword} className="grid gap-4">
      <Field label={t("Your name")} name="fullName">{(c) => <Input {...c} autoComplete="name" defaultValue={name} dir="auto" />}</Field>
      <Field label={t("New password")} name="password" hint={t("At least 12 characters")}>{(c) => <Input {...c} type="password" autoComplete="new-password" dir="ltr" />}</Field>
      <SubmitButton>{t("Save and continue")}</SubmitButton>
    </ActionForm>
  );
}
