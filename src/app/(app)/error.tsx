"use client";

import { useT } from "@/components/app/i18n";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  return (
    <div role="alert" className="max-w-md py-10">
      <h1 className="text-xl font-semibold">{t("This page could not be loaded")}</h1>
      <p className="mt-1 text-muted-foreground">{t("Your data has not changed. Try again, and contact an administrator if it keeps happening.")}</p>
      {error.digest ? <p className="mt-1 text-muted-foreground">{t("Reference: {digest}", { digest: error.digest })}</p> : null}
      <Button className="mt-4" onClick={reset}>{t("Try again")}</Button>
    </div>
  );
}
