import Link from "next/link";
import { FilterBar } from "@/components/app/client-bits";
import { Empty, PageHeader, Pagination } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { EMIRATE_NAMES, EMIRATES, type Emirate } from "@/domain/geography";
import { ORIGIN_LABELS, STAGE_LABELS } from "@/domain/labels";
import { PIPELINE } from "@/domain/pipeline";
import { personName } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listDuplicates } from "@/server/services/companies";
import { companyFilters, listCompanies, PAGE_SIZE } from "@/server/services/companies";
import { listMembers } from "@/server/services/admin";
import { listSegments } from "@/server/services/segments";
import { CompanyTable } from "./company-table";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Companies");

const SCORE_STEPS = [20, 40, 60, 80];

export default async function CompaniesPage({ searchParams }: PageProps<"/companies">) {
  const actor = await requireActor();
  const t = await getT();
  const params = await searchParams;
  const single = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const filters = companyFilters.parse({ ...single, q: single.q ?? "", sort: single.sort ?? "newest", page: single.page ?? 1 });
  const [{ rows, total }, segments, members, duplicates] = await Promise.all([
    listCompanies(actor, filters), listSegments(actor), listMembers(actor, true), can(actor, "duplicates.resolve") ? listDuplicates(actor) : [],
  ]);
  const filtered = Boolean(filters.q || filters.segment || filters.emirate || filters.stage || filters.owner || filters.origin || filters.fit || filters.intent || filters.readiness || filters.research);
  const href = (page: number) => {
    const next = new URLSearchParams(Object.entries(single).filter((e): e is [string, string] => typeof e[1] === "string" && e[0] !== "page"));
    if (page > 1) next.set("page", String(page));
    return `/companies?${next}`;
  };
  return (
    <>
      <PageHeader title={t("Companies")} description={filtered ? t.count(total, "match", "matches") : t.count(total, "company", "companies")}>
        {duplicates.length ? <Button asChild variant="outline"><Link href="/companies/duplicates">{t("Review {pairs}", { pairs: t.count(duplicates.length, "possible duplicate") })}</Link></Button> : null}
        <Button asChild variant="outline"><Link href="/discover/import">{t("Import")}</Link></Button>
      </PageHeader>
      <FilterBar>
        <Input type="search" name="q" defaultValue={filters.q} placeholder={t("Search name, website or phone")} aria-label={t("Search companies. Press slash to focus")} className="col-span-2 md:w-64" />
        <NativeSelect name="segment" defaultValue={filters.segment ?? ""} aria-label={t("Segment")} className="md:w-44">
          <option value="">{t("Any segment")}</option><option value="none">{t("No segment")}</option>
          {segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </NativeSelect>
        <NativeSelect name="emirate" defaultValue={filters.emirate ?? ""} aria-label={t("Emirate")} className="md:w-36">
          <option value="">{t("Any emirate")}</option><option value="none">{t("Unknown")}</option>
          {EMIRATES.map((e) => <option key={e} value={e}>{EMIRATE_NAMES[e][t.locale]}</option>)}
        </NativeSelect>
        <NativeSelect name="stage" defaultValue={filters.stage ?? ""} aria-label={t("Status")} className="md:w-40">
          <option value="">{t("Any status")}</option>
          {PIPELINE.map((s) => <option key={s} value={s}>{t(STAGE_LABELS[s])}</option>)}
        </NativeSelect>
        <NativeSelect name="owner" defaultValue={filters.owner ?? ""} aria-label={t("Salesperson")} className="md:w-40">
          <option value="">{t("Anyone")}</option><option value="me">{t("Mine")}</option><option value="none">{t("Unassigned")}</option>
          {members.filter((m) => m.user_id !== actor.userId).map((m) => <option key={m.user_id} value={m.user_id}>{personName(m.full_name, m.email)}</option>)}
        </NativeSelect>
        <NativeSelect name="origin" defaultValue={filters.origin ?? ""} aria-label={t("Source")} className="md:w-36">
          <option value="">{t("Any source")}</option>
          {Object.entries(ORIGIN_LABELS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
        </NativeSelect>
        {([["fit", t("Company fit"), t("Any company fit")], ["intent", t("Buying intent"), t("Any buying intent")], ["readiness", t("Contact readiness"), t("Any contact readiness")]] as const).map(([name, label, any]) => (
          <NativeSelect key={name} name={name} defaultValue={filters[name] ?? ""} aria-label={label} className="md:w-48">
            <option value="">{any}</option>
            {SCORE_STEPS.map((n) => <option key={n} value={n}>{t("{label} {score}+", { label, score: n })}</option>)}
          </NativeSelect>
        ))}
        <NativeSelect name="research" defaultValue={filters.research ?? ""} aria-label={t("Research")} className="md:w-44">
          <option value="">{t("Any research")}</option><option value="none">{t("Not researched")}</option><option value="active">{t("Being researched")}</option><option value="done">{t("Researched")}</option><option value="stale">{t("Researched over 90 days ago")}</option>
        </NativeSelect>
        <NativeSelect name="sort" defaultValue={filters.sort === "newest" ? "" : filters.sort} aria-label={t("Sort by")} className="md:w-36">
          <option value="">{t("Newest first")}</option><option value="priority">{t("Highest priority")}</option><option value="oldest">{t("Oldest first")}</option><option value="updated">{t("Last updated")}</option><option value="name">{t("Name")}</option>
        </NativeSelect>
      </FilterBar>
      {rows.length ? (
        <>
          <CompanyTable
            canAssign={can(actor, "companies.assign")} canResearch={can(actor, "research.bulk")}
            members={members.map((m) => ({ id: m.user_id, name: personName(m.full_name, m.email) }))}
            rows={rows.map((r) => ({
              id: r.id, name: r.name, established: r.name_established, domain: r.canonical_domain, segment: r.segment_name,
              emirates: t.join((r.emirates ?? []).map((e) => EMIRATE_NAMES[e as Emirate][t.locale])), stage: r.stage, stageLabel: t(STAGE_LABELS[r.stage]),
              owner: r.owner_id ? personName(r.owner_name, r.owner_email) : null, sources: t.join((r.origins ?? []).map((o) => t(ORIGIN_LABELS[o as keyof typeof ORIGIN_LABELS]))),
              added: t.date(r.created_at), duplicate: r.has_duplicate,
              score: r.overall_priority === null ? null : { fit: r.company_fit!, intent: r.buying_intent!, readiness: r.contact_readiness!, priority: Math.round(r.overall_priority), coverage: Math.round(r.evidence_coverage! * 100) },
            }))}
          />
          <Pagination page={filters.page} pageSize={PAGE_SIZE} total={total} href={href} />
        </>
      ) : filtered || filters.page > 1 ? (
        <Empty title={t("No companies match")} action={{ href: "/companies", label: t("Clear filters") }}>{t("Try fewer filters or a shorter search.")}</Empty>
      ) : (
        <Empty title={t("No companies yet")} action={{ href: "/discover", label: t("Find companies") }}>{t("Run a search campaign or import a list to fill this table.")}</Empty>
      )}
    </>
  );
}
