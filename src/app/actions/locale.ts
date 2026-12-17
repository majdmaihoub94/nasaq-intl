"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { isLocale, LOCALE_COOKIE } from "@/lib/i18n";
import { env } from "@/server/env";

/** Remembers the chosen language in this browser for a year. It holds no personal data. */
export async function setLocale(form: FormData) {
  const locale = form.get("locale");
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true, secure: Boolean(env().APP_URL?.startsWith("https://")) });
  revalidatePath("/", "layout");
}
