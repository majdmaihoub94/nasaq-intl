"use client";

import { Building2, CalendarCheck, FileSearch, KanbanSquare, Search, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";

/** A section is added here in the phase that makes it work. */
const ITEMS = [
  { href: "/today", label: "Today", icon: CalendarCheck, mobile: true },
  { href: "/pipeline", label: "Pipeline", icon: KanbanSquare, mobile: true },
  { href: "/companies", label: "Companies", icon: Building2, mobile: true },
  { href: "/discover", label: "Discover", icon: Search, mobile: true },
  { href: "/research", label: "Research", icon: FileSearch, mobile: false },
  { href: "/settings", label: "Settings", icon: Settings, mobile: true },
];

export function Nav({ placement }: { placement: "side" | "bottom" }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className={placement === "side" ? "grid gap-0.5" : "grid grid-cols-5"}>
      {ITEMS.filter((item) => placement === "side" || item.mobile).map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href} href={href} aria-current={active ? "page" : undefined}
            className={cn(
              placement === "side"
                ? "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                : "flex h-14 flex-col items-center justify-center gap-0.5 text-xs text-muted-foreground",
              active && (placement === "side" ? "bg-accent font-medium text-foreground" : "font-medium text-primary"),
            )}
          >
            <Icon className={placement === "side" ? "size-4" : "size-5"} aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function SubNav({ items, label }: { items: { href: string; label: string; exact?: boolean }[]; label: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="-mx-4 mb-5 flex gap-5 overflow-x-auto border-b px-4 md:mx-0 md:px-0">
      {items.map((item) => {
        const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}
            className={cn("-mb-px border-b-2 border-transparent py-2 whitespace-nowrap text-muted-foreground hover:text-foreground", active && "border-primary font-medium text-foreground")}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
