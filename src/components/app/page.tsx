import Link from "next/link";
import { cn } from "cn";
import { Button } from "@/components/ui/button";

export function PageHeader({ title, back, children, description }: { title: React.ReactNode; back?: { href: string; label: string }; description?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="mb-5">
      {back ? <Link href={back.href} className="mb-1 inline-block text-muted-foreground hover:text-foreground hover:underline">← {back.label}</Link> : null}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold break-words" dir="auto">{title}</h1>
          {description ? <div className="mt-0.5 max-w-prose text-muted-foreground">{description}</div> : null}
        </div>
        {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
      </div>
    </header>
  );
}

export function Section({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0", className)}>
      <div className="mb-2 flex min-h-7 items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export const Panel = ({ className, ...props }: React.ComponentProps<"div">) => <div className={cn("rounded-lg border bg-card", className)} {...props} />;

export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: { href: string; label: string } }) {
  return (
    <div className="rounded-lg border border-dashed px-4 py-8 text-center">
      <p className="font-medium">{title}</p>
      {children ? <div className="mx-auto mt-1 max-w-md text-muted-foreground">{children}</div> : null}
      {action ? <Button asChild className="mt-4"><Link href={action.href}>{action.label}</Link></Button> : null}
    </div>
  );
}

const TONES = {
  neutral: "bg-muted-foreground/60", active: "bg-primary", good: "bg-success", warn: "bg-warning", bad: "bg-destructive",
} as const;
export type Tone = keyof typeof TONES;

export const STATUS_TONES: Record<string, Tone> = {
  queued: "neutral", running: "active", retrying: "warn", completed: "good", succeeded: "good", partial: "warn", failed: "bad", dead_letter: "bad", cancelled: "neutral",
  discovered: "neutral", research_pending: "active", qualified: "good", fetched: "good", verified: "good", disputed: "bad", unverified: "neutral", disqualified: "bad", active: "good", paused: "warn", archived: "neutral", invited: "warn", deactivated: "neutral",
  pending: "neutral", needs_review: "warn", accepted: "good", rejected: "neutral", error: "bad", done: "good", skipped: "neutral", settled: "good", reserved: "active", released: "neutral",
};

export function Status({ value, label }: { value: string; label: string }) {
  return (
    <span className="whitespace-nowrap">
      <span aria-hidden className={cn("mr-1.5 inline-block size-1.5 rounded-full align-middle", TONES[STATUS_TONES[value] ?? "neutral"])} />
      {label}
    </span>
  );
}

export function Notice({ tone = "warn", title, children }: { tone?: "warn" | "bad" | "neutral"; title: string; children?: React.ReactNode }) {
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={cn("mb-4 rounded-lg border px-3 py-2.5", tone === "warn" && "border-warning/40 bg-warning/5", tone === "bad" && "border-destructive/40 bg-destructive/5", tone === "neutral" && "bg-card")}>
      <p className="font-medium">{title}</p>
      {children ? <div className="text-muted-foreground">{children}</div> : null}
    </div>
  );
}

/** Scrolls sideways inside its own box, never the page. */
export const TableWrap = ({ children, label }: { children: React.ReactNode; label: string }) => (
  <div role="region" aria-label={label} tabIndex={0} className="relative overflow-x-auto rounded-lg border bg-card focus-visible:outline-2 focus-visible:outline-ring">{children}</div>
);
export const Table = ({ className, ...props }: React.ComponentProps<"table">) => <table className={cn("w-full border-collapse text-left", className)} {...props} />;
export const Th = ({ className, ...props }: React.ComponentProps<"th">) => <th scope="col" className={cn("h-9 border-b bg-muted/60 px-3 font-medium whitespace-nowrap text-muted-foreground", className)} {...props} />;
export const Td = ({ className, ...props }: React.ComponentProps<"td">) => <td className={cn("border-b px-3 py-2 align-top [tr:last-child>&]:border-b-0", className)} {...props} />;

export function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-1.5">
      {items.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="min-w-0 break-words" dir="auto">{value ?? <span className="text-muted-foreground">Unknown</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Pagination({ page, pageSize, total, href }: { page: number; pageSize: number; total: number; href: (page: number) => string }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (last === 1) return null;
  return (
    <nav aria-label="Pages" className="mt-3 flex items-center justify-between gap-3">
      <p className="text-muted-foreground tabular-nums">{((page - 1) * pageSize + 1).toLocaleString("en")}–{Math.min(page * pageSize, total).toLocaleString("en")} of {total.toLocaleString("en")}</p>
      <div className="flex gap-2">
        {page > 1 ? <Button asChild variant="outline" size="sm"><Link href={href(page - 1)}>Previous</Link></Button> : null}
        {page < last ? <Button asChild variant="outline" size="sm"><Link href={href(page + 1)}>Next</Link></Button> : null}
      </div>
    </nav>
  );
}

/** A link to a third-party site, marked as such. The text is never rendered as HTML. */
export function External({ href, children }: { href: string; children: React.ReactNode }) {
  return /^https?:\/\//i.test(href) ? (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2 hover:no-underline">
      {children}<span className="sr-only"> (opens in a new tab)</span>
    </a>
  ) : <>{children}</>;
}

export const CompanyName = ({ name, established }: { name: string; established: boolean }) => (
  <>
    <bdi>{name}</bdi>
    {established ? null : <span className="font-normal text-muted-foreground"> name not established</span>}
  </>
);
