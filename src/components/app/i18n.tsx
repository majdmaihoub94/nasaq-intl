"use client";

import { createContext, useContext, useMemo } from "react";
import { translator, type Locale, type Vars } from "@/lib/i18n";

const LocaleContext = createContext<Locale>("en");

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

/** The translator, for client components. */
export function useT() {
  const locale = useContext(LocaleContext);
  return useMemo(() => translator(locale), [locale]);
}

/** Translates a fixed text inside a component that can render on either side, such as a shared table part. */
export function T({ children, vars }: { children: string; vars?: Vars }) {
  return useT()(children, vars);
}
