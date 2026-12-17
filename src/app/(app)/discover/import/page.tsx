import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/app/page";
import { requireActor } from "@/server/auth/session";
import { listSegments } from "@/server/services/segments";
import { cn } from "cn";
import { CsvImport, UrlImport } from "./import-forms";

export const metadata: Metadata = { title: "Import companies" };

export default async function ImportPage({ searchParams }: PageProps<"/discover/import">) {
  const actor = await requireActor();
  const csv = (await searchParams).type === "csv";
  const segments = (await listSegments(actor, true)).map((s) => ({ id: s.id, name: s.name }));
  return (
    <>
      <PageHeader title="Import companies" back={{ href: "/discover", label: "Discover" }} description="Companies you already have are matched, not added twice." />
      <nav aria-label="Import type" className="mb-5 flex gap-5 border-b">
        {[{ label: "Websites", href: "/discover/import", on: !csv }, { label: "CSV file", href: "/discover/import?type=csv", on: csv }].map((t) => (
          <Link key={t.label} href={t.href} aria-current={t.on ? "page" : undefined} className={cn("-mb-px border-b-2 border-transparent py-2 text-muted-foreground hover:text-foreground", t.on && "border-primary font-medium text-foreground")}>{t.label}</Link>
        ))}
      </nav>
      {csv ? <CsvImport segments={segments} /> : <UrlImport segments={segments} />}
    </>
  );
}
