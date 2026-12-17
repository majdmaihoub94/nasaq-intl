"use client";

import { Tabs } from "radix-ui";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";

export type PageTab = { value: string; label: string; count?: number; content: React.ReactNode };

/** Splits a long page into tabs. The open tab is kept in the address, so a reload or a shared link opens it again. */
export function PageTabs({ tabs, label, param = "tab" }: { tabs: PageTab[]; label: string; param?: string }) {
  const params = useSearchParams();
  const asked = params.get(param);
  const [value, setValue] = useState(tabs.some((t) => t.value === asked) ? asked! : tabs[0]!.value);
  const change = (next: string) => {
    setValue(next);
    const url = new URL(window.location.href);
    if (next === tabs[0]!.value) url.searchParams.delete(param);
    else url.searchParams.set(param, next);
    window.history.replaceState(window.history.state, "", url);
  };
  // A link to something in another tab, such as an evidence row, opens that tab first.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reveal = (id: string) => {
      const target = id ? document.getElementById(decodeURIComponent(id)) : null;
      const panel = target?.closest<HTMLElement>("[data-tab]");
      if (!target || !panel || !root.current?.contains(panel) || panel.dataset.state === "active") return;
      setValue(panel.dataset.tab!);
      requestAnimationFrame(() => target.scrollIntoView({ block: "center" }));
    };
    const click = (event: MouseEvent) => {
      const link = (event.target as HTMLElement).closest?.<HTMLAnchorElement>("a[href*='#']");
      if (link && link.pathname === window.location.pathname) reveal(link.hash.slice(1));
    };
    reveal(window.location.hash.slice(1));
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  }, []);
  return (
    <Tabs.Root ref={root} value={value} onValueChange={change} className="min-w-0">
      <Tabs.List aria-label={label} className="surface mb-5 flex w-full gap-1 overflow-x-auto rounded-2xl p-1 [scrollbar-width:none] md:w-fit">
        {tabs.map((t) => (
          <Tabs.Trigger key={t.value} value={t.value}
            className={cn("flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 font-medium whitespace-nowrap text-muted-foreground transition hover:bg-secondary hover:text-foreground",
              "data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm")}>
            {t.label}
            {t.count !== undefined ? <span className="rounded-full bg-black/5 px-1.5 text-xs tabular-nums in-data-[state=active]:bg-white/20">{t.count}</span> : null}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {tabs.map((t) => (
        <Tabs.Content key={t.value} value={t.value} data-tab={t.value} forceMount className="grid min-w-0 content-start gap-5 outline-none data-[state=inactive]:hidden">{t.content}</Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
