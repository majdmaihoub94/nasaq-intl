import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { claimCompanyAction, deleteCompanyAction } from "@/app/actions/companies";
import { ActionButton } from "@/components/app/action-button";
import { CompanyName, Empty, External, Facts, Notice, PageHeader, Panel, Section, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import { EMIRATE_NAMES } from "@/domain/geography";
import { FIELD_LABELS, ORIGIN_LABELS, STAGE_LABELS } from "@/domain/labels";
import { formatDate, formatDateTime, personName } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listMembers } from "@/server/services/admin";
import { canEditCompany, getCompany } from "@/server/services/companies";
import { listSegments } from "@/server/services/segments";
import { AssignForm, EditCompany, StageForm } from "./company-forms";

export const metadata: Metadata = { title: "Company" };

const CONFIDENCE = { high: "High", medium: "Medium", low: "Low" } as const;
const VERIFICATION = { verified: "Verified", unverified: "Not verified", disputed: "Disputed" } as const;

export default async function CompanyPage({ params }: PageProps<"/companies/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await getCompany(actor, id);
  if (!data) notFound();
  const { company, locations, sources, evidence, activities, duplicates } = data;
  if (company.merged_into_id) redirect(`/companies/${company.merged_into_id}`);
  const [segments, members] = await Promise.all([listSegments(actor), can(actor, "companies.assign") ? listMembers(actor, true) : []]);
  const editable = canEditCompany(actor, company);
  const owner = company.owner_id ? personName(company.owner_name, company.owner_email) : null;
  const places = locations.map((l) => [l.address, l.district, l.city, l.emirate ? EMIRATE_NAMES[l.emirate].en : null].filter(Boolean).join(", "));
  const latest = (field: string) => evidence.find((e) => e.field === field);
  const unverified = (field: string) => {
    const claim = latest(field);
    return claim && claim.verification !== "verified" ? <span className="text-muted-foreground"> not verified</span> : null;
  };

  return (
    <>
      <PageHeader back={{ href: "/companies", label: "Companies" }} title={<CompanyName name={company.name} established={company.name_established} />}
        description={<span className="flex flex-wrap gap-x-4"><Status value={company.stage} label={STAGE_LABELS[company.stage]} /><span>{owner ? <>Owned by <bdi>{owner}</bdi></> : "Unassigned"}</span></span>}>
        {!company.owner_id ? <ActionButton action={claimCompanyAction.bind(null, id)} success="This company is now yours">Take this company</ActionButton> : null}
        {editable ? (
          <EditCompany id={id} segments={segments.map((s) => ({ id: s.id, name: s.name }))}
            values={{ name: company.name, website: company.website_url ?? "", phone: company.phone ?? "", email: company.email ?? "", description: company.description ?? "", segmentId: company.segment_id ?? "" }} />
        ) : null}
      </PageHeader>

      {duplicates.length ? (
        <Notice title={duplicates.length === 1 ? "This may be a duplicate" : `This may duplicate ${duplicates.length} companies`}>
          Looks similar to {duplicates.map((d, i) => {
            const other = d.a_id === id ? { id: d.b_id, name: d.b_name } : { id: d.a_id, name: d.a_name };
            return <span key={d.id}>{i ? ", " : ""}<Link href={`/companies/${other.id}`} className="underline"><bdi>{other.name}</bdi></Link></span>;
          })}. {can(actor, "duplicates.resolve") ? <Link href="/companies/duplicates" className="underline">Review duplicates</Link> : "A manager will decide."}
        </Notice>
      ) : null}
      {company.stage === "disqualified" ? <Notice tone="neutral" title="Not suitable">{company.stage_reason}</Notice> : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid content-start gap-6">
          <Section title="Overview">
            <Panel className="p-4">
              <Facts items={[
                ["Website", company.website_url ? <><External href={company.website_url}>{company.canonical_domain ?? company.website_url}</External>{unverified("website")}</> : null],
                ["Phone", company.phone ? <><a href={`tel:${company.phone}`} className="text-primary underline underline-offset-2">{company.phone}</a>{unverified("phone")}</> : null],
                ["Email", company.email ? <>{company.email}{unverified("email")}</> : null],
                ["Location", places.length ? <>{places.map((p, i) => <span key={p}>{i ? "; " : ""}{p}</span>)}{unverified("emirate")}</> : null],
                ["Description", company.description],
                ["Segment", company.segment_name],
              ]} />
            </Panel>
          </Section>

          {company.segment_name ? (
            <Section title="Segment guidance">
              <Panel className="p-4">
                <p className="mb-3 text-muted-foreground">General advice for {company.segment_name}. It is not based on research into this company.</p>
                <Facts items={[
                  ["Relevant services", company.relevant_services?.join(", ") || null], ["Who to approach", company.target_job_titles?.join(", ") || null],
                  ["Partnership", company.partnership_opportunities || null], ["Approach", company.outreach_approach || null],
                ]} />
              </Panel>
            </Section>
          ) : null}

          <Section title="Evidence">
            {evidence.length ? (
              <TableWrap label="Evidence">
                <Table>
                  <thead><tr><Th>Claim</Th><Th>Source</Th><Th>Retrieved</Th><Th>Confidence</Th><Th>Status</Th></tr></thead>
                  <tbody>{evidence.map((e) => (
                    <tr key={e.id}>
                      <Td className="min-w-52"><span className="text-muted-foreground">{FIELD_LABELS[e.field] ?? e.field}: </span><bdi>{e.field === "emirate" && e.value in EMIRATE_NAMES ? EMIRATE_NAMES[e.value as keyof typeof EMIRATE_NAMES].en : e.value}</bdi>
                        {e.supporting_text && e.supporting_text !== e.value ? <span className="block text-muted-foreground">Page title: <bdi>{e.supporting_text}</bdi></span> : null}</Td>
                      <Td>{ORIGIN_LABELS[e.origin]}{e.source_url ? <span className="block max-w-56 truncate"><External href={e.source_url}>{e.source_url.replace(/^https?:\/\//, "")}</External></span> : null}</Td>
                      <Td className="whitespace-nowrap">{formatDate(e.retrieved_at)}</Td>
                      <Td>{CONFIDENCE[e.confidence]}</Td>
                      <Td className="whitespace-nowrap">{VERIFICATION[e.verification]}{e.verifier_email ? <span className="block text-muted-foreground">by <bdi>{personName(e.verifier_name, e.verifier_email)}</bdi></span> : null}</Td>
                    </tr>
                  ))}</tbody>
                </Table>
              </TableWrap>
            ) : <Empty title="No evidence recorded" />}
          </Section>
        </div>

        <div className="grid content-start gap-6">
          <Section title="Next step">
            <Panel className="grid gap-4 p-4">
              {editable ? <StageForm id={id} stage={company.stage} reason={company.stage_reason ?? ""} /> : <p className="text-muted-foreground">This company belongs to <bdi>{owner}</bdi>. Ask a manager if it should be reassigned.</p>}
              {can(actor, "companies.assign") ? <AssignForm id={id} owner={company.owner_id ?? ""} members={members.map((m) => ({ id: m.user_id, name: personName(m.full_name, m.email) }))} /> : null}
            </Panel>
          </Section>
          <Section title="Sources">
            <Panel><ul className="divide-y">{sources.map((s) => (
              <li key={s.id} className="px-4 py-2.5">
                <p className="font-medium">{s.run_id ? <Link href={`/discover/runs/${s.run_id}`} className="hover:underline">{ORIGIN_LABELS[s.origin]}</Link> : ORIGIN_LABELS[s.origin]}</p>
                {s.source_note ? <p dir="auto">{s.source_note}</p> : null}
                {s.licence_note ? <p className="text-muted-foreground">Licence: {s.licence_note}</p> : null}
                <p className="text-muted-foreground">{formatDate(s.retrieved_at)} · {s.export_allowed ? "Export allowed" : "Export not allowed"}</p>
              </li>
            ))}</ul></Panel>
          </Section>
          <Section title="Activity">
            {activities.length ? <Panel><ol className="divide-y">{activities.map((a) => (
              <li key={a.id} className="px-4 py-2.5"><p dir="auto">{a.summary}</p><p className="text-muted-foreground"><bdi>{a.actor_email ? personName(a.actor_name, a.actor_email) : "System"}</bdi> · {formatDateTime(a.occurred_at)}</p></li>
            ))}</ol></Panel> : <Empty title="No activity yet" />}
          </Section>
          {can(actor, "companies.delete") ? (
            <ActionButton variant="destructive" className="justify-self-start" action={deleteCompanyAction.bind(null, id)} success="Company deleted"
              confirm={{ title: "Delete this company?", body: "This permanently deletes the company, its evidence, sources and activity. It cannot be undone. A later search may find the company again. To stop that, mark it as not suitable instead.", button: "Delete permanently" }}>
              Delete company
            </ActionButton>
          ) : null}
        </div>
      </div>
    </>
  );
}
