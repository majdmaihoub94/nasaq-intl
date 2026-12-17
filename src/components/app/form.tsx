"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { useT } from "@/components/app/i18n";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/result";
import { cn } from "cn";

type Outcome = ActionResult<{ redirectTo?: string } | undefined | void | Record<string, unknown>>;

const FormState = createContext<{ errors: Record<string, string>; pending: boolean }>({ errors: {}, pending: false });

/** Submits to a server action and keeps what was typed when it fails. */
export function ActionForm({
  action, children, success, onSuccess, className,
}: {
  action: (form: FormData) => Promise<Outcome>;
  children: React.ReactNode;
  success?: string;
  onSuccess?: () => void;
  className?: string;
}) {
  const router = useRouter();
  const t = useT();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    start(async () => {
      let result: Outcome;
      try {
        result = await action(form);
      } catch {
        result = { ok: false, code: "network", error: t("The server could not be reached. Check your connection and try again.") };
      }
      if (result.ok) {
        setErrors({});
        setMessage(null);
        if (success) toast.success(success);
        onSuccess?.();
        const target = (result.data as { redirectTo?: string } | undefined)?.redirectTo;
        if (target) router.push(target);
        return;
      }
      setErrors(result.fieldErrors ?? {});
      setMessage(result.error);
      const first = Object.keys(result.fieldErrors ?? {})[0];
      if (first) element.querySelector<HTMLElement>(`[name="${CSS.escape(first)}"]`)?.focus();
    });
  };

  return (
    <FormState value={{ errors, pending }}>
      <form onSubmit={submit} className={className} noValidate aria-busy={pending}>
        {children}
        {message ? <p role="alert" className="mt-3 text-sm text-destructive">{message}</p> : null}
      </form>
    </FormState>
  );
}

export function SubmitButton({ children, pendingText, ...props }: React.ComponentProps<typeof Button> & { pendingText?: string }) {
  const { pending } = useContext(FormState);
  const t = useT();
  return (
    <Button type="submit" disabled={pending || props.disabled} {...props}>
      {pending ? (pendingText ?? t("Saving…")) : children}
    </Button>
  );
}

/** Label, control, hint and error, wired together for assistive technology. */
export function Field({
  label, name, hint, optional, className, children,
}: {
  label: string;
  name: string;
  hint?: React.ReactNode;
  optional?: boolean;
  className?: string;
  children: (control: { id: string; name: string; "aria-invalid"?: true; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const { errors } = useContext(FormState);
  const t = useT();
  const id = useId();
  const error = errors[name];
  return (
    <div className={cn("grid content-start gap-1", className)}>
      <label htmlFor={id} className="font-medium">
        {label}
        {optional ? <span className="font-normal text-muted-foreground"> {t("(optional)")}</span> : null}
      </label>
      {children({ id, name, ...(error ? { "aria-invalid": true as const } : {}), ...(error || hint ? { "aria-describedby": `${id}-note` } : {}) })}
      {error ? <p id={`${id}-note`} className="text-destructive">{error}</p> : hint ? <p id={`${id}-note`} className="text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function CheckboxGroup({ legend, name, options, selected, hint }: { legend: string; name: string; options: { value: string; label: string }[]; selected: string[]; hint?: string }) {
  const { errors } = useContext(FormState);
  return (
    <fieldset aria-describedby={errors[name] || hint ? `${name}-note` : undefined}>
      <legend className="mb-1 font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        {options.map((o) => (
          <label key={o.value} className="flex items-center gap-2 max-md:min-h-10 md:min-h-7">
            <input type="checkbox" name={name} value={o.value} defaultChecked={selected.includes(o.value)} className="size-4 accent-primary" />
            {o.label}
          </label>
        ))}
      </div>
      {errors[name] ? <p id={`${name}-note`} className="text-destructive">{errors[name]}</p> : hint ? <p id={`${name}-note`} className="text-muted-foreground">{hint}</p> : null}
    </fieldset>
  );
}

export function CheckField({ name, label, hint, defaultChecked }: { name: string; label: string; hint?: string; defaultChecked?: boolean }) {
  const { errors } = useContext(FormState);
  const id = useId();
  return (
    <div className="flex items-start gap-2">
      <input id={id} type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-0.5 size-4 shrink-0 accent-primary" aria-describedby={hint || errors[name] ? `${id}-note` : undefined} />
      <div>
        <label htmlFor={id} className="font-medium">{label}</label>
        {errors[name] ? <p id={`${id}-note`} className="text-destructive">{errors[name]}</p> : hint ? <p id={`${id}-note`} className="text-muted-foreground">{hint}</p> : null}
      </div>
    </div>
  );
}
