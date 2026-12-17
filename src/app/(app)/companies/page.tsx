import type { Metadata } from "next";
import Link from "next/link";
import { FilterBar } from "@/components/app/client-bits";
import { Empty, PageHeader, Pagination } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { EMIRATE_NAMES, EMIRATES, type Emirate } from "@/domain/geography";
import { ORIGIN_LABELS, STAGE_LABELS } from "@/domain/labels";
import { PIPELINE } from "@/domain/pipeline";
import { count, formatDate, personName } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listDuplicates } from "@/server/services/companies";
import { companyFilters, listCompanies, PAGE_SIZE } from "@/server/services/companies";
import { listMembers } from "@/server/services/admin";
import { listSegments } from "@/server/services/segments";
import { CompanyTable } from "./company-table";

export const metadata: Metadata = { title: "Companies" };

const SCORE_STEPS = [20, 40, 60, 80];

export default async function CompaniesPage({ searchParams }: PageProps<"/companies">) {
  const actor = await requireActor();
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
      <PageHeader title="Companies" description={filtered ? `${count(total, "match", "matches")}` : count(total, "company", "companies")}>
        {duplicates.length ? <Button asChild variant="outline"><Link href="/companies/duplicates">Review {count(duplicates.length, "possible duplicate")}</Link></Button> : null}
        <Button asChild variant="outline"><Link href="/discover/import">Import</Link></Button>
      </PageHeader>
      <FilterBar>
        <Input type="search" name="q" defaultValue={filters.q} placeholder="Search name, website or phone" aria-label="Search companies. Press slash to focus" className="col-span-2 md:w-64" />
        <NativeSelect name="segment" defaultValue={filters.segment ?? ""} aria-label="Segment" className="md:w-44">
          <option value="">Any segment</option><option value="none">No segment</option>
          {segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </NativeSelect>
        <NativeSelect name="emirate" defaultValue={filters.emirate ?? ""} aria-label="Emirate" className="md:w-36">
          <option value="">Any emirate</option><option value="none">Unknown</option>
          {EMIRATES.map((e) => <option key={e} value={e}>{EMIRATE_NAMES[e].en}</option>)}
        </NativeSelect>
        <NativeSelect name="stage" defaultValue={filters.stage ?? ""} aria-label="Status" className="md:w-40">
          <option value="">Any status</option>
          {PIPELINE.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
        </NativeSelect>
        <NativeSelect name="owner" defaultValue={filters.owner ?? ""} aria-label="Salesperson" className="md:w-40">
          <option value="">Anyone</option><option value="me">Mine</option><option value="none">Unassigned</option>
          {members.filter((m) => m.user_id !== actor.userId).map((m) => <option key={m.user_id} value={m.user_id}>{personName(m.full_name, m.email)}</option>)}
        </NativeSelect>
        <NativeSelect name="origin" defaultValue={filters.origin ?? ""} aria-label="Source" className="md:w-36">
          <option value="">Any source</option>
          {Object.entries(ORIGIN_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </NativeSelect>
        {([["fit", "Company fit"], ["intent", "Buying intent"], ["readiness", "Contact readiness"]] as const).map(([name, label]) => (
          <NativeSelect key={name} name={name} defaultValue={filters[name] ?? ""} aria-label={label} className="md:w-48">
            <option value="">Any {label.toLowerCase()}</option>
            {SCORE_STEPS.map((n) => <option key={n} value={n}>{label} {n}+</option>)}
          </NativeSelect>
        ))}
        <NativeSelect name="research" defaultValue={filters.research ?? ""} aria-label="Research" className="md:w-44">
          <option value="">Any research</option><option value="none">Not researched</option><option value="active">Being researched</option><option value="done">Researched</option><option value="stale">Researched over 90 days ago</option>
        </NativeSelect>
        <NativeSelect name="sort" defaultValue={filters.sort === "newest" ? "" : filters.sort} aria-label="Sort by" className="md:w-36">
          <option value="">Newest first</option><option value="priority">Highest priority</option><option value="oldest">Oldest first</option><option value="updated">Last updated</option><option value="name">Name</option>
        </NativeSelect>
      </FilterBar>
      {rows.length ? (
        <>
          <CompanyTable
            canAssign={can(actor, "companies.assign")} canResearch={can(actor, "research.bulk")}
            members={members.map((m) => ({ id: m.user_id, name: personName(m.full_name, m.email) }))}
            rows={rows.map((r) => ({
              id: r.id, name: r.name, established: r.name_established, domain: r.canonical_domain, segment: r.segment_name,
              emirates: (r.emirates ?? []).map((e) => EMIRATE_NAMES[e as Emirate].en).join(", "), stage: r.stage, stageLabel: STAGE_LABELS[r.stage],
              owner: r.owner_id ? personName(r.owner_name, r.owner_email) : null, sources: (r.origins ?? []).map((o) => ORIGIN_LABELS[o as keyof typeof ORIGIN_LABELS]).join(", "),
              added: formatDate(r.created_at), duplicate: r.has_duplicate,
              score: r.overall_priority === null ? null : { fit: r.company_fit!, intent: r.buying_intent!, readiness: r.contact_readiness!, priority: Math.round(r.overall_priority), coverage: Math.round(r.evidence_coverage! * 100) },
            }))}
          />
          <Pagination page={filters.page} pageSize={PAGE_SIZE} total={total} href={href} />
        </>
      ) : filtered || filters.page > 1 ? (
        <Empty title="No companies match" action={{ href: "/companies", label: "Clear filters" }}>Try fewer filters or a shorter search.</Empty>
      ) : (
        <Empty title="No companies yet" action={{ href: "/discover", label: "Find companies" }}>Run a search campaign or import a list to fill this table.</Empty>
      )}
    </>
  );
}
