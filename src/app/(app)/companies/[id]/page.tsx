import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { claimCompanyAction, deleteCompanyAction } from "@/app/actions/companies";
import { ActionButton } from "@/components/app/action-button";
import { PageTabs } from "@/components/app/page-tabs";
import { CompanyName, Empty, External, Facts, Notice, PageHeader, Panel, Section, Status } from "@/components/app/page";
import { EMIRATE_NAMES } from "@/domain/geography";
import { ORIGIN_LABELS, STAGE_LABELS } from "@/domain/labels";
import { callingAllowed } from "@/domain/outreach";
import { personName } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listMembers } from "@/server/services/admin";
import { canEditCompany, getCompany } from "@/server/services/companies";
import { contactProblems, emailCheckProblem } from "@/server/services/contacts";
import { draftingProblem, getSalesView } from "@/server/services/outreach";
import { EVIDENCE_KINDS } from "@/server/services/evidence";
import { getResearch, researchProblems } from "@/server/services/research";
import { listSegments } from "@/server/services/segments";
import { AssignForm, EditCompany, StageForm } from "./company-forms";
import { EvidenceSection, IntelligenceSection, ResearchSection, ScoreSection } from "./intelligence";
import { ContactsSection, OutreachSection, TasksSection, WorkingNotice } from "./sales";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Company");

export default async function CompanyPage({ params }: PageProps<"/companies/[id]">) {
  const actor = await requireActor();
  const t = await getT();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await getCompany(actor, id);
  if (!data) notFound();
  const { company, locations, sources, evidence, activities, duplicates, score, intelligence } = data;
  if (company.merged_into_id) redirect(`/companies/${company.merged_into_id}`);
  const [segments, members, research, sales] = await Promise.all([listSegments(actor), can(actor, "companies.assign") ? listMembers(actor, true) : [], getResearch(actor, id), getSalesView(actor, id)]);
  const editable = canEditCompany(actor, company);
  const claims = editable && !company.owner_id;
  const callingNow = callingAllowed(new Date());
  const memberOptions = members.map((m) => ({ id: m.user_id, name: personName(m.full_name, m.email) }));
  const owner = company.owner_id ? personName(company.owner_name, company.owner_email) : null;
  const places = locations.map((l) => [l.address, l.district, l.city, l.emirate ? EMIRATE_NAMES[l.emirate][t.locale] : null].filter((part): part is string => Boolean(part))).map((parts) => t.join(parts));
  const latest = (field: string) => evidence.find((e) => e.field === field);
  const unverified = (field: string) => {
    const claim = latest(field);
    return claim && claim.verification !== "verified" ? <span className="text-muted-foreground"> {t("not verified")}</span> : null;
  };

  return (
    <>
      <PageHeader back={{ href: "/companies", label: t("Companies") }} title={<CompanyName name={company.name} established={company.name_established} />}
        description={<span className="flex flex-wrap gap-x-4"><Status value={company.stage} label={t(STAGE_LABELS[company.stage])} /><span>{owner ? <>{t("Owned by")} <bdi>{owner}</bdi></> : t("Unassigned")}</span></span>}>
        {!company.owner_id ? <ActionButton action={claimCompanyAction.bind(null, id)} success={t("This company is now yours")}>{t("Take this company")}</ActionButton> : null}
        {editable ? (
          <EditCompany id={id} segments={segments.map((s) => ({ id: s.id, name: s.name }))}
            values={{ name: company.name, website: company.website_url ?? "", phone: company.phone ?? "", email: company.email ?? "", description: company.description ?? "", segmentId: company.segment_id ?? "" }} />
        ) : null}
      </PageHeader>

      {duplicates.length ? (
        <Notice title={duplicates.length === 1 ? t("This may be a duplicate") : t("This may duplicate {companies}", { companies: t.count(duplicates.length, "company", "companies") })}>
          {t("Looks similar to")} {duplicates.map((d, i) => {
            const other = d.a_id === id ? { id: d.b_id, name: d.b_name } : { id: d.a_id, name: d.a_name };
            return <span key={d.id}>{i ? (t.locale === "ar" ? "، " : ", ") : ""}<Link href={`/companies/${other.id}`} className="underline"><bdi>{other.name}</bdi></Link></span>;
          })}. {can(actor, "duplicates.resolve") ? <Link href="/companies/duplicates" className="underline">{t("Review duplicates")}</Link> : t("A manager will decide.")}
        </Notice>
      ) : null}
      {company.stage === "disqualified" || company.stage === "lost" ? <Notice tone="neutral" title={company.stage === "lost" ? t("Lost") : t("Not suitable")}>{company.stage_reason}</Notice> : null}
      <WorkingNotice owner={owner} mine={company.owner_id === actor.userId} manager={can(actor, "companies.edit_any")} contacted={sales.history[0]?.performed_at ?? null} />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <PageTabs label={t("Company sections")} tabs={[
          { value: "overview", label: t("Overview"), content: <>
            {intelligence ? <IntelligenceSection intelligence={intelligence} evidence={evidence} latestRunId={research?.run.id ?? null} /> : null}
            <Section title={t("Overview")}>
            <Panel className="p-4">
              <Facts items={[
                [t("Website"), company.website_url ? <><External href={company.website_url}><bdi dir="ltr">{company.canonical_domain ?? company.website_url}</bdi></External>{unverified("website")}</> : null],
                [t("Phone"), company.phone ? <><a href={`tel:${company.phone}`} className="text-primary underline underline-offset-2"><bdi dir="ltr">{company.phone}</bdi></a>{unverified("phone")}</> : null],
                [t("Email"), company.email ? <><bdi dir="ltr">{company.email}</bdi>{unverified("email")}</> : null],
                [t("Location"), places.length ? <>{places.map((p, i) => <span key={p}>{i ? (t.locale === "ar" ? "؛ " : "; ") : ""}{p}</span>)}{unverified("emirate")}</> : null],
                [t("Description"), company.description ? <span dir="auto">{company.description}</span> : null],
                [t("Segment"), company.segment_name ? <bdi>{company.segment_name}</bdi> : null],
              ]} />
            </Panel>
          </Section>
            {company.segment_name && !intelligence ? (
            <Section title={t("Segment guidance")}>
              <Panel className="p-4">
                <p className="mb-3 text-muted-foreground">{t("General advice for {segment}. It is not based on research into this company.", { segment: company.segment_name })}</p>
                <Facts items={[
                  [t("Relevant services"), company.relevant_services?.length ? <span dir="auto">{t.join(company.relevant_services)}</span> : null], [t("Who to approach"), company.target_job_titles?.length ? <span dir="auto">{t.join(company.target_job_titles)}</span> : null],
                  [t("Partnership"), company.partnership_opportunities ? <span dir="auto">{company.partnership_opportunities}</span> : null], [t("Approach"), company.outreach_approach ? <span dir="auto">{company.outreach_approach}</span> : null],
                ]} />
              </Panel>
            </Section>
          ) : null}
          </> },
          { value: "contacts", label: t("Contacts and outreach"), count: sales.contacts.length, content: <>
            <ContactsSection companyId={id} companyName={company.name} view={sales} editable={editable} claims={claims} searchProblems={contactProblems()} checkProblem={emailCheckProblem()}
            titles={company.target_job_titles ?? []} hasDomain={Boolean(company.canonical_domain)} callingNow={callingNow} />
            <OutreachSection companyId={id} view={sales} evidence={evidence} editable={editable} claims={claims} claudeProblem={draftingProblem()} callingNow={callingNow} />
          </> },
          { value: "evidence", label: t("Scores and evidence"), count: evidence.length, content: <>
            {score ? <ScoreSection score={score} evidence={evidence} people={new Map(sales.contacts.map((c) => [c.id, c.full_name ?? c.job_title ?? t("a contact")]))}
            replies={new Set(sales.history.map((h) => h.id))} /> : null}
            <EvidenceSection companyId={id} evidence={evidence} editable={editable} kinds={Object.entries(EVIDENCE_KINDS).map(([value, k]) => ({ value, label: t(k.label) }))} />
          </> },
          { value: "research", label: t("Research and sources"), content: <>
            <ResearchSection companyId={id} research={research} problems={researchProblems()} hasWebsite={Boolean(company.website_url && company.canonical_domain)} editable={editable} researchedAt={company.researched_at} />
            <Section title={t("Sources")}>
            <Panel><ul className="divide-y">{sources.map((s) => (
              <li key={s.id} className="px-4 py-2.5">
                <p className="font-medium">{s.run_id ? <Link href={`/discover/runs/${s.run_id}`} className="hover:underline">{t(ORIGIN_LABELS[s.origin])}</Link> : t(ORIGIN_LABELS[s.origin])}</p>
                {s.source_url ? <p className="truncate"><External href={s.source_url}><bdi dir="ltr">{s.source_url.replace(/^https?:\/\/(www\.)?/, "")}</bdi></External></p> : null}
                {s.source_note ? <p dir="auto">{s.source_note}</p> : null}
                {s.licence_note ? <p className="text-muted-foreground">{t("Licence:")} <bdi>{s.licence_note}</bdi></p> : null}
                <p className="text-muted-foreground">{t.date(s.retrieved_at)} · {s.export_allowed ? t("Export allowed") : t("Export not allowed")}</p>
              </li>
            ))}</ul></Panel>
          </Section>
          </> },
          { value: "activity", label: t("Activity"), count: activities.length, content: <>
            <Section title={t("Activity")}>
            {activities.length ? <Panel><ol className="divide-y">{activities.map((a) => (
              <li key={a.id} className="px-4 py-2.5"><p dir="auto">{t.message(a.summary)}</p><p className="text-muted-foreground"><bdi>{a.actor_email ? personName(a.actor_name, a.actor_email) : t("System")}</bdi> · {t.dateTime(a.occurred_at)}</p></li>
            ))}</ol></Panel> : <Empty title={t("No activity yet")} />}
          </Section>
            {can(actor, "companies.delete") ? (
            <ActionButton variant="destructive" className="justify-self-start" action={deleteCompanyAction.bind(null, id)} success={t("Company deleted")}
              confirm={{ title: t("Delete this company?"), body: t("This permanently deletes the company, its evidence, research, scores and activity. It cannot be undone. A later search may find the company again. To stop that, mark it as not suitable instead."), button: t("Delete permanently") }}>
              {t("Delete company")}
            </ActionButton>
          ) : null}
          </> },
        ]} />

        <aside className="grid content-start gap-5">
          <Section title={t("Next step")}>
            <Panel className="grid gap-4 p-4">
              {editable ? <StageForm id={id} stage={company.stage} reason={company.stage_reason ?? ""} /> : <p className="text-muted-foreground">{t("This company belongs to")} <bdi>{owner}</bdi>. {t("Ask a manager if it should be reassigned.")}</p>}
              {can(actor, "companies.assign") ? <AssignForm id={id} owner={company.owner_id ?? ""} members={memberOptions} /> : null}
            </Panel>
          </Section>
          <TasksSection companyId={id} view={sales} editable={editable} members={can(actor, "tasks.assign") ? memberOptions : []} me={actor.userId} />
        </aside>
      </div>
    </>
  );
}
