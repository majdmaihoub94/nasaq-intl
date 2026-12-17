import { cookies } from "next/headers";
import { cache } from "react";
import { isLocale, LOCALE_COOKIE, translator, type Locale } from "@/lib/i18n";

/** The language this browser chose. English unless Arabic was picked. */
export const getLocale = cache(async (): Promise<Locale> => {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : "en";
});

/** The translator for this request, for server components and actions. */
export const getT = cache(async () => translator(await getLocale()));

/** A page's browser title in the reader's language. */
export const pageTitle = (title: string) => async () => ({ title: (await getT())(title) });
