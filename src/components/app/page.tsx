import { ArrowUpRight, CircleAlert, Inbox, Info, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { T } from "@/components/app/i18n";
import { Button } from "@/components/ui/button";

export function PageHeader({ title, back, children, description }: { title: React.ReactNode; back?: { href: string; label: string }; description?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="mb-6">
      {back ? <Link href={back.href} className="mb-2 inline-flex h-7 items-center rounded-full border border-white bg-white/60 px-3 text-xs font-medium text-muted-foreground shadow-xs hover:bg-white hover:text-foreground"><span aria-hidden className="inline-block rtl:rotate-180">←</span>&nbsp;{back.label}</Link> : null}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight break-words md:text-3xl" dir="auto">{title}</h1>
          {description ? <div className="mt-1 max-w-prose text-muted-foreground">{description}</div> : null}
        </div>
        {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
      </div>
    </header>
  );
}

export function Section({ title, action, children, className, id }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} data-slot="section" className={cn("surface min-w-0 rounded-3xl p-4 md:p-5", className)}>
      <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 className="text-[1.05rem] font-semibold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A small rounded link, for "see all" and similar. */
export const LinkPill = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link href={href} className="inline-flex h-8 items-center gap-1 rounded-full border border-white bg-white/75 px-3 text-xs font-medium text-foreground shadow-xs ring-1 ring-black/5 transition hover:bg-white">
    <ArrowUpRight aria-hidden className="size-3.5 text-brand-teal" />{children}
  </Link>
);

/** A card. Inside a section it becomes a lighter tile. */
export const Panel = ({ className, ...props }: React.ComponentProps<"div">) => <div data-slot="panel" className={cn("surface overflow-hidden rounded-2xl", className)} {...props} />;

export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: { href: string; label: string } }) {
  return (
    <div className="rounded-2xl border border-dashed border-input/80 bg-white/40 px-4 py-8 text-center">
      <span aria-hidden className="mx-auto mb-2 grid size-10 place-items-center rounded-full bg-accent text-brand-teal"><Inbox className="size-5" /></span>
      <p className="font-medium">{title}</p>
      {children ? <div className="mx-auto mt-1 max-w-md text-muted-foreground">{children}</div> : null}
      {action ? <Button asChild className="mt-4"><Link href={action.href}>{action.label}</Link></Button> : null}
    </div>
  );
}

const TONES = {
  neutral: "bg-slate-100 text-slate-600 ring-slate-200", active: "bg-sky-50 text-sky-700 ring-sky-200", good: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  warn: "bg-amber-50 text-amber-800 ring-amber-200", bad: "bg-rose-50 text-rose-700 ring-rose-200",
} as const;
export type Tone = keyof typeof TONES;

export const STATUS_TONES: Record<string, Tone> = {
  queued: "neutral", running: "active", retrying: "warn", completed: "good", succeeded: "good", partial: "warn", failed: "bad", dead_letter: "bad", cancelled: "neutral",
  discovered: "neutral", research_pending: "active", qualified: "good", fetched: "good", verified: "good", disputed: "bad", unverified: "neutral", disqualified: "bad", active: "good", paused: "warn", archived: "neutral", invited: "warn", deactivated: "neutral",
  pending: "neutral", needs_review: "warn", accepted: "good", rejected: "neutral", error: "bad", done: "good", skipped: "neutral", settled: "good", reserved: "active", released: "neutral",
};

export function Status({ value, label }: { value: string; label: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", TONES[STATUS_TONES[value] ?? "neutral"])}>
      <span aria-hidden className="size-1.5 rounded-full bg-current opacity-70" />
      {label}
    </span>
  );
}

export function Notice({ tone = "warn", title, children }: { tone?: "warn" | "bad" | "neutral"; title: string; children?: React.ReactNode }) {
  const Icon = tone === "bad" ? CircleAlert : tone === "warn" ? TriangleAlert : Info;
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={cn("mb-4 flex gap-3 rounded-2xl border px-3.5 py-3", tone === "warn" && "border-amber-200 bg-amber-50/80", tone === "bad" && "border-rose-200 bg-rose-50/80", tone === "neutral" && "border-white bg-white/70")}>
      <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", tone === "warn" && "text-amber-600", tone === "bad" && "text-rose-600", tone === "neutral" && "text-brand-teal")} />
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        {children ? <div className="text-muted-foreground">{children}</div> : null}
      </div>
    </div>
  );
}

/** Scrolls sideways inside its own box, never the page. */
export const TableWrap = ({ children, label }: { children: React.ReactNode; label: string }) => (
  <div role="region" aria-label={label} tabIndex={0} data-slot="panel" className="surface relative overflow-x-auto rounded-2xl focus-visible:outline-2 focus-visible:outline-ring">{children}</div>
);
export const Table = ({ className, ...props }: React.ComponentProps<"table">) => <table className={cn("w-full border-collapse text-start", className)} {...props} />;
export const Th = ({ className, ...props }: React.ComponentProps<"th">) => <th scope="col" className={cn("h-10 border-b px-3 text-xs font-medium tracking-wide whitespace-nowrap text-muted-foreground uppercase", className)} {...props} />;
export const Td = ({ className, ...props }: React.ComponentProps<"td">) => <td className={cn("border-b border-border/70 px-3 py-2.5 align-top transition-colors [tbody_tr:hover>&]:bg-white/70 [tr:last-child>&]:border-b-0", className)} {...props} />;

export function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-1.5">
      {items.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="min-w-0 break-words" dir="auto">{value ?? <span className="text-muted-foreground"><T>Unknown</T></span>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Pagination({ page, pageSize, total, href }: { page: number; pageSize: number; total: number; href: (page: number) => string }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (last === 1) return null;
  return (
    <nav aria-labelledby="pages-label" className="mt-3 flex items-center justify-between gap-3">
      <span id="pages-label" className="sr-only"><T>Pages</T></span>
      <p className="text-muted-foreground tabular-nums"><T vars={{ from: (page - 1) * pageSize + 1, to: Math.min(page * pageSize, total), total }}>{"{from}–{to} of {total}"}</T></p>
      <div className="flex gap-2">
        {page > 1 ? <Button asChild variant="outline" size="sm"><Link href={href(page - 1)}><T>Previous</T></Link></Button> : null}
        {page < last ? <Button asChild variant="outline" size="sm"><Link href={href(page + 1)}><T>Next</T></Link></Button> : null}
      </div>
    </nav>
  );
}

/** A link to a third-party site, marked as such. The text is never rendered as HTML. */
export function External({ href, children }: { href: string; children: React.ReactNode }) {
  return /^https?:\/\//i.test(href) ? (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline decoration-brand-teal/50 underline-offset-2 hover:decoration-brand-teal">
      {children}<span className="sr-only"> <T>(opens in a new tab)</T></span>
    </a>
  ) : <>{children}</>;
}

export const CompanyName = ({ name, established }: { name: string; established: boolean }) => (
  <>
    <bdi>{name}</bdi>
    {established ? null : <span className="font-normal text-muted-foreground"> <T>name not established</T></span>}
  </>
);
