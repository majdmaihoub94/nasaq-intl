"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useT } from "@/components/app/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ActionResult } from "@/lib/result";

type Props = Omit<React.ComponentProps<typeof Button>, "onClick"> & {
  action: () => Promise<ActionResult<unknown>>;
  success?: string;
  /** Asks first. Use for anything destructive or costly. */
  confirm?: { title: string; body: React.ReactNode; button: string };
  /** Runs when the server asks for confirmation, such as repeating a paid search. */
  onConfirmRequired?: () => Promise<ActionResult<unknown>>;
  confirmRequiredTitle?: string;
  confirmRequiredButton?: string;
};

export function ActionButton({ action, success, confirm, onConfirmRequired, confirmRequiredTitle, confirmRequiredButton, children, ...props }: Props) {
  const router = useRouter();
  const t = useT();
  const [pending, start] = useTransition();
  const [prompt, setPrompt] = useState<{ title: string; body: React.ReactNode; button: string; run: Props["action"] } | null>(null);

  const run = (work: Props["action"]) => start(async () => {
    let result: ActionResult<unknown>;
    try {
      result = await work();
    } catch {
      toast.error(t("The server could not be reached. Check your connection and try again."));
      return;
    }
    if (!result.ok) {
      if (result.code === "confirm" && onConfirmRequired) {
        setPrompt({ title: confirmRequiredTitle ?? t("Run the same searches again?"), body: result.error, button: confirmRequiredButton ?? t("Continue"), run: onConfirmRequired });
      } else {
        setPrompt(null);
        toast.error(result.error);
      }
      return;
    }
    setPrompt(null);
    if (success) toast.success(success);
    const target = (result.data as { redirectTo?: string } | undefined)?.redirectTo;
    if (target) router.push(target);
  });

  return (
    <>
      <Button type="button" {...props} disabled={pending || props.disabled} onClick={() => (confirm ? setPrompt({ ...confirm, run: action }) : run(action))}>
        {children}
      </Button>
      <Dialog open={prompt !== null} onOpenChange={(open) => !open && !pending && setPrompt(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{prompt?.title}</DialogTitle>
            <DialogDescription asChild><div>{prompt?.body}</div></DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setPrompt(null)}>{t("Cancel")}</Button>
            <Button type="button" variant={props.variant === "destructive" ? "destructive" : "default"} disabled={pending} onClick={() => prompt && run(prompt.run)}>
              {pending ? t("Working…") : prompt?.button}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
