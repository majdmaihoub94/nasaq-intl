"use client";

import { Building2, CalendarCheck, FileSearch, KanbanSquare, Search, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";
import { useT } from "./i18n";

/** A section is added here in the phase that makes it work. */
const ITEMS = [
  { href: "/today", label: "Today", icon: CalendarCheck, mobile: true },
  { href: "/pipeline", label: "Pipeline", icon: KanbanSquare, mobile: true },
  { href: "/companies", label: "Companies", icon: Building2, mobile: true },
  { href: "/discover", label: "Discover", icon: Search, mobile: true },
  { href: "/research", label: "Research", icon: FileSearch, mobile: false },
  { href: "/settings", label: "Settings", icon: Settings, mobile: true },
];

export function Nav({ placement }: { placement: "top" | "bottom" }) {
  const pathname = usePathname();
  const t = useT();
  const top = placement === "top";
  return (
    <nav aria-label={t("Main")} className={top ? "flex gap-1 overflow-x-auto rounded-xl bg-secondary/70 p-1" : "grid grid-cols-5"}>
      {ITEMS.filter((item) => top || item.mobile).map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href} href={href} aria-current={active ? "page" : undefined}
            className={cn(
              top
                ? "flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 font-medium text-muted-foreground transition hover:bg-white/70 hover:text-foreground"
                : "flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-xs text-muted-foreground transition",
              active && (top ? "bg-white text-foreground shadow-sm ring-1 ring-black/5" : "bg-accent font-medium text-primary"),
            )}
          >
            <Icon className={cn(top ? "size-4" : "size-5", active && "text-brand-teal")} aria-hidden />
            {t(label)}
          </Link>
        );
      })}
    </nav>
  );
}

export function SubNav({ items, label }: { items: { href: string; label: string; exact?: boolean }[]; label: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="surface mb-5 flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl p-1">
      {items.map((item) => {
        const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}
            className={cn("flex h-8 items-center rounded-lg px-3 whitespace-nowrap text-muted-foreground transition hover:bg-secondary hover:text-foreground", active && "bg-primary font-medium text-primary-foreground hover:bg-primary hover:text-primary-foreground")}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
