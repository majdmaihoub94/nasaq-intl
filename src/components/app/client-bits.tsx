"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

/** Reloads the server data while something is in progress and the tab is visible. */
export function AutoRefresh({ active, every = 2500 }: { active: boolean; every?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => document.visibilityState === "visible" && router.refresh(), every);
    return () => clearInterval(timer);
  }, [active, every, router]);
  return null;
}

/** Filters live in the URL, so a view can be bookmarked or shared. "/" moves to the search box. */
export function FilterBar({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [pending, start] = useTransition();
  const query = useSearchParams().toString();
  const applied = useRef(query);

  // Back, forward and "Clear filters" change the address without touching the
  // fields. Our own changes are skipped, so typing is never overwritten.
  useEffect(() => {
    if (query === applied.current) return;
    applied.current = query;
    const params = new URLSearchParams(query);
    for (const field of form.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select") ?? []) field.value = params.get(field.name) ?? "";
  }, [query]);

  const apply = () => {
    clearTimeout(timer.current);
    if (!form.current) return;
    const params = new URLSearchParams();
    for (const [key, value] of new FormData(form.current)) if (typeof value === "string" && value) params.set(key, value);
    const next = params.toString();
    applied.current = next;
    start(() => router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false }));
  };

  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key !== "/" || event.metaKey || event.ctrlKey || target.closest("input, textarea, select, [role=dialog]")) return;
      const search = form.current?.querySelector<HTMLInputElement>("input[type=search]");
      if (!search) return;
      event.preventDefault();
      search.focus();
    };
    document.addEventListener("keydown", focus);
    return () => {
      document.removeEventListener("keydown", focus);
      clearTimeout(timer.current);
    };
  }, []);

  return (
    <form ref={form} role="search" aria-busy={pending} className="mb-3 grid grid-cols-2 gap-2 md:flex md:flex-wrap"
      onSubmit={(e) => { e.preventDefault(); apply(); }}
      onChange={(e) => {
        clearTimeout(timer.current);
        if ((e.target as unknown as HTMLInputElement).type === "search") timer.current = setTimeout(apply, 300);
        else apply();
      }}>
      {children}
    </form>
  );
}
