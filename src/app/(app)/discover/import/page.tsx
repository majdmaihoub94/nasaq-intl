import Link from "next/link";
import { PageHeader } from "@/components/app/page";
import { requireActor } from "@/server/auth/session";
import { listSegments } from "@/server/services/segments";
import { cn } from "cn";
import { CsvImport, UrlImport } from "./import-forms";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Import companies");

export default async function ImportPage({ searchParams }: PageProps<"/discover/import">) {
  const actor = await requireActor();
  const t = await getT();
  const csv = (await searchParams).type === "csv";
  const segments = (await listSegments(actor, true)).map((s) => ({ id: s.id, name: s.name }));
  return (
    <>
      <PageHeader title={t("Import companies")} back={{ href: "/discover", label: t("Discover") }} description={t("Companies you already have are matched, not added twice.")} />
      <nav aria-label={t("Import type")} className="mb-5 flex gap-5 border-b">
        {[{ label: t("Websites"), href: "/discover/import", on: !csv }, { label: t("CSV file"), href: "/discover/import?type=csv", on: csv }].map((tab) => (
          <Link key={tab.label} href={tab.href} aria-current={tab.on ? "page" : undefined} className={cn("-mb-px border-b-2 border-transparent py-2 text-muted-foreground hover:text-foreground", tab.on && "border-primary font-medium text-foreground")}>{tab.label}</Link>
        ))}
      </nav>
      {csv ? <CsvImport segments={segments} /> : <UrlImport segments={segments} />}
    </>
  );
}
