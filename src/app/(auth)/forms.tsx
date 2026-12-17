"use client";

import { setPassword, signIn } from "@/app/actions/auth";
import { ActionForm, Field, SubmitButton } from "@/components/app/form";
import { Input } from "@/components/ui/input";

export function SignInForm({ next }: { next: string }) {
  return (
    <ActionForm action={signIn} className="grid gap-4">
      <input type="hidden" name="next" value={next} />
      <Field label="Email" name="email">{(c) => <Input {...c} type="email" autoComplete="username" autoFocus />}</Field>
      <Field label="Password" name="password">{(c) => <Input {...c} type="password" autoComplete="current-password" />}</Field>
      <SubmitButton pendingText="Signing in…">Sign in</SubmitButton>
    </ActionForm>
  );
}

export function PasswordForm({ name }: { name: string }) {
  return (
    <ActionForm action={setPassword} className="grid gap-4">
      <Field label="Your name" name="fullName">{(c) => <Input {...c} autoComplete="name" defaultValue={name} />}</Field>
      <Field label="New password" name="password" hint="At least 12 characters">{(c) => <Input {...c} type="password" autoComplete="new-password" />}</Field>
      <SubmitButton>Save and continue</SubmitButton>
    </ActionForm>
  );
}
