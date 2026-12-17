import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/lib/result";
import { requireActor } from "@/server/auth/session";
import type { Actor } from "@/server/auth/permissions";
import { AppError } from "@/server/errors";
import { log } from "@/server/log";
import { getT } from "../locale";

/** Turns every outcome into a result the form can show, in the reader's language. Unexpected errors are logged, not shown. */
export async function attempt<T>(work: () => Promise<T>): Promise<ActionResult<T>> {
  const result = await settle(work);
  if (result.ok) return result;
  const t = await getT();
  return { ...result, error: t.message(result.error), ...(result.fieldErrors ? { fieldErrors: Object.fromEntries(Object.entries(result.fieldErrors).map(([k, v]) => [k, t.message(v)])) } : {}) };
}

async function settle<T>(work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AppError) return { ok: false, code: error.code, error: error.message };
    if (error instanceof z.ZodError) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of error.issues) fieldErrors[String(issue.path[0] ?? "form")] ??= issue.message;
      return { ok: false, code: "invalid", error: "Check the highlighted fields.", fieldErrors };
    }
    log.error("Action failed", { error });
    return { ok: false, code: "internal", error: "Something went wrong and nothing was saved. Try again." };
  }
}

export const asActor = <T>(work: (actor: Actor) => Promise<T>) => attempt(async () => work(await requireActor()));

export const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};
export const lines = (form: FormData, name: string) => text(form, name).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
export const orNull = (value: string) => value || null;
export const id = (value: unknown) => z.uuid("This link is not valid.").parse(value);
