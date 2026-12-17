import { cancelResearchAction, judgeEvidenceAction, researchCompanyAction } from "@/app/actions/research";
import { retryJobAction } from "@/app/actions/discovery";
import { ActionButton } from "@/components/app/action-button";
import { AutoRefresh } from "@/components/app/client-bits";
import { Empty, External, Notice, Panel, Section, Status, Table, TableWrap, Td, Th } from "@/components/app/page";
import {
  FACTOR_LABELS, FACTOR_STATE_LABELS, FIELD_LABELS, ORIGIN_LABELS, PAGE_KIND_LABELS, PAGE_STATUS_LABELS, PROJECT_STAGE_LABELS, READINESS_LABELS, RUN_STATUS_LABELS, STRENGTH_LABELS, TRIGGER_LABELS,
} from "@/domain/labels";
import { SERVICE_NAMES } from "@/domain/research/advice";
import { parseEmirate, EMIRATE_NAMES } from "@/domain/geography";
import { count, formatDate, formatUsd, personName } from "@/lib/format";
import type { getCompany } from "@/server/services/companies";
import type { getResearch } from "@/server/services/research";
import { AddEvidence } from "./research-forms";

type Data = NonNullable<Awaited<ReturnType<typeof getCompany>>>;
type Evidence = Data["evidence"];

const CONFIDENCE = { high: "High", medium: "Medium", low: "Low" } as const;
const VERIFICATION = { verified: "Verified", unverified: "Not verified", disputed: "Disputed" } as const;
const STALE_MS = 90 * 24 * 60 * 60_000;

/** Links a statement to the numbered rows of the evidence table. */
function Cites({ ids, evidence }: { ids: string[]; evidence: Evidence }) {
  const numbers = ids.map((id) => evidence.findIndex((e) => e.id === id) + 1).filter((n) => n > 0);
  if (!numbers.length) return <span className="text-muted-foreground"> (its source has since been replaced)</span>;
  return <span className="whitespace-nowrap text-muted-foreground"> [{numbers.map((n, i) => <span key={n}>{i ? ", " : ""}<a href={`#evidence-${n}`} className="text-primary underline underline-offset-2" aria-label={`Evidence ${n}`}>{n}</a></span>)}]</span>;
}

type Point = { text: string; evidence: string[] };

export function IntelligenceSection({ intelligence, evidence, latestRunId }: { intelligence: NonNullable<Data["intelligence"]>; evidence: Evidence; latestRunId: string | null }) {
  const { content } = intelligence;
  const disputed = new Set(evidence.filter((e) => e.verification === "disputed").map((e) => e.id));
  const sound = <T extends Point>(points: T[]) => points.filter((p) => !p.evidence.some((id) => disputed.has(id)));
  const all = [...content.summary, ...content.relevance, ...content.services, ...content.approach, ...content.offer];
  const hidden = all.length - sound(all).length;
  const points = (items: Point[]) => (
    <ul className="grid gap-1">{sound(items).map((p) => <li key={p.text}><span dir="auto">{p.text}</span><Cites ids={p.evidence} evidence={evidence} /></li>)}</ul>
  );
  const plain = (items: string[]) => <ul className="grid list-disc gap-1 ps-4">{items.map((t) => <li key={t} dir="auto">{t}</li>)}</ul>;
  const main: [string, React.ReactNode][] = [
    ["Why it is relevant", sound(content.relevance).length ? points(content.relevance) : null],
    ["Suitable services", sound(content.services).length ? (
      <ul className="grid gap-1">{sound(content.services).map((s) => <li key={s.service}><span className="font-medium">{SERVICE_NAMES[s.service]}.</span> <span dir="auto">{s.text}</span><Cites ids={s.evidence} evidence={evidence} /></li>)}</ul>
    ) : null],
    ["Who to approach", sound(content.approach).length ? points(content.approach) : null], ["What to offer", sound(content.offer).length ? points(content.offer) : null],
    ["Next action", content.nextAction ? <p dir="auto">{content.nextAction}</p> : null],
  ];
  const more: [string, string[]][] = [["Questions to ask", content.questions], ["Likely objections", content.objections], ["Risks and unknowns", content.risks]];
  const shownMore = more.filter(([, items]) => items.length);
  return (
    <Section title="Summary">
      <Panel className="p-4">
        {latestRunId && intelligence.research_run_id && intelligence.research_run_id !== latestRunId ? <p className="mb-3 text-muted-foreground">Written before the latest research, so parts may be out of date.</p> : null}
        {sound(content.summary).length ? <div className="mb-4">{points(content.summary)}</div> : null}
        <dl className="grid gap-3">{main.map(([title, body]) => (
          <div key={title}><dt className="font-medium">{title}</dt><dd>{body ?? <span className="text-muted-foreground">The evidence does not say.</span>}</dd></div>
        ))}</dl>
        {shownMore.length ? (
          <details className="mt-3 border-t pt-3">
            <summary className="cursor-pointer font-medium">{shownMore.map(([t]) => t.toLowerCase()).join(", ").replace(/^./, (c) => c.toUpperCase())}</summary>
            <dl className="mt-2 grid gap-3">{shownMore.map(([title, items]) => <div key={title}><dt className="font-medium">{title}</dt><dd>{plain(items)}</dd></div>)}</dl>
          </details>
        ) : null}
        <p className="mt-3 border-t pt-3 text-muted-foreground">
          Written by Claude on {formatDate(intelligence.created_at)} from the evidence below. Numbers link to it. Check before you rely on it.{hidden ? ` ${count(hidden, "statement")} hidden because the evidence was disputed.` : ""}
        </p>
      </Panel>
    </Section>
  );
}

function Breakdown({ title, rows, evidence }: { title: string; rows: NonNullable<Data["score"]>["breakdown"]["fit"]; evidence: Evidence }) {
  return (
    <Table aria-label={title}>
      <thead><tr><Th>{title}</Th><Th>Evidence</Th><Th className="text-end">Points</Th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.key}>
          <Td>{FACTOR_LABELS[r.key] ?? r.key}</Td>
          <Td className={r.state === "unknown" ? "text-muted-foreground" : undefined}>{FACTOR_STATE_LABELS[r.state]}{r.evidence.length ? <Cites ids={r.evidence} evidence={evidence} /> : null}</Td>
          <Td className="text-end tabular-nums">{Math.round(r.points * 10) / 10} of {r.weight}</Td>
        </tr>
      ))}</tbody>
    </Table>
  );
}

/** Readiness rests on evidence, on contacts and on recorded replies. Names each that still exists. */
function ReadinessCites({ ids, evidence, people, replies }: { ids: string[]; evidence: Evidence; people: Map<string, string>; replies: Set<string> }) {
  const named = ids.flatMap((id) => people.get(id) ?? []);
  const answered = ids.filter((id) => replies.has(id)).length;
  const numbered = ids.some((id) => evidence.some((e) => e.id === id));
  if (!named.length && !answered && !numbered) return <span className="text-muted-foreground"> (its source has since been removed)</span>;
  return (
    <>
      {numbered ? <Cites ids={ids} evidence={evidence} /> : null}
      {named.length ? <span className="text-muted-foreground"> · <bdi>{named.slice(0, 3).join(", ")}</bdi>{named.length > 3 ? ` and ${named.length - 3} more` : ""}</span> : null}
      {answered ? <span className="text-muted-foreground"> · {answered === 1 ? "a recorded reply" : `${answered} recorded replies`}</span> : null}
    </>
  );
}

export function ScoreSection({ score, evidence, people = new Map(), replies = new Set() }: { score: NonNullable<Data["score"]>; evidence: Evidence; people?: Map<string, string>; replies?: Set<string> }) {
  const { breakdown: b } = score;
  const percent = (n: number) => `${Math.round(n * 100)}%`;
  const tiles: [string, number, string][] = [
    ["Priority", Math.round(score.overall_priority), `${percent(score.evidence_coverage)} of evidence known`], ["Company fit", score.company_fit, `${percent(b.fitCoverage)} known`],
    ["Buying intent", score.buying_intent, `${percent(b.intentCoverage)} known`], ["Contact readiness", score.contact_readiness, `${b.readiness.filter((r) => r.state === "yes").length} of ${b.readiness.length} confirmed`],
  ];
  return (
    <Section title="Scores">
      <Panel>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-t-2xl bg-border/70 sm:grid-cols-4">{tiles.map(([label, value, note]) => (
          <div key={label} className="bg-white/80 px-4 py-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd><span className="text-2xl font-semibold tracking-tight text-primary tabular-nums">{value}</span><span className="block text-muted-foreground">{note}</span></dd></div>
        ))}</dl>
        <details className="border-t">
          <summary className="cursor-pointer px-4 py-2.5 font-medium">How this was worked out</summary>
          <div className="grid gap-4 border-t p-4">
            <p className="max-w-prose text-muted-foreground">
              Calculated with version {score.rule_version} of the scoring rules{b.confidence ? `, from evidence of ${CONFIDENCE[b.confidence].toLowerCase()} overall confidence` : ""}. Unknown means no evidence either way, not a point against the company. Missing contacts do not lower the priority.
            </p>
            <Breakdown title="Company fit" rows={b.fit} evidence={evidence} />
            <Breakdown title="Buying intent" rows={b.intent} evidence={evidence} />
            <Table aria-label="Contact readiness">
              <thead><tr><Th>Contact readiness</Th><Th>Evidence</Th></tr></thead>
              <tbody>{b.readiness.map((r) => (
                <tr key={r.key}><Td>{READINESS_LABELS[r.key] ?? r.key}</Td><Td className={r.state === "yes" ? undefined : "text-muted-foreground"}>{{ yes: "Yes", no: "No", unknown: "Unknown" }[r.state]}{r.state === "yes" && r.evidence.length ? <ReadinessCites ids={r.evidence} evidence={evidence} people={people} replies={replies} /> : null}</Td></tr>
              ))}</tbody>
            </Table>
          </div>
        </details>
      </Panel>
    </Section>
  );
}

export function EvidenceSection({ companyId, evidence, editable, kinds }: { companyId: string; evidence: Evidence; editable: boolean; kinds: { value: string; label: string }[] }) {
  return (
    <Section title="Evidence" action={editable ? <AddEvidence id={companyId} kinds={kinds} /> : undefined}>
      {evidence.length ? (
        <TableWrap label="Evidence">
          <Table>
            <thead><tr><Th className="pe-0">No.</Th><Th>Claim</Th><Th>Source</Th><Th>Check</Th></tr></thead>
            <tbody>{evidence.map((e, i) => {
              const emirate = e.field === "emirate" ? parseEmirate(e.value) : null;
              const meaning = [
                e.factor && e.strength ? `${STRENGTH_LABELS[e.strength]}: ${FACTOR_LABELS[e.factor]!.toLowerCase()}` : null,
                e.project_stage ? PROJECT_STAGE_LABELS[e.project_stage].toLowerCase() : null, e.stated_on ? `dated ${formatMonth(e.stated_on)}` : null,
              ].filter((m) => m !== null);
              return (
                <tr key={e.id} id={`evidence-${i + 1}`} className="scroll-mt-4 target:bg-accent">
                  <Td className="pe-0 text-muted-foreground tabular-nums">{i + 1}</Td>
                  <Td className="max-w-md min-w-52">
                    <span className="text-muted-foreground">{FIELD_LABELS[e.field] ?? e.field}: </span><bdi>{emirate ? EMIRATE_NAMES[emirate].en : e.value}</bdi>
                    {e.supporting_text && e.supporting_text !== e.value ? <span className="block text-muted-foreground">{e.origin === "website" ? <q dir="auto">{e.supporting_text}</q> : <bdi>{e.supporting_text}</bdi>}</span> : null}
                    {meaning.length ? <span className="block">{meaning.join(", ")}</span> : null}
                  </Td>
                  <Td>{ORIGIN_LABELS[e.origin]}{e.source_url ? <span className="block max-w-40 truncate"><External href={e.source_url}>{e.source_url.replace(/^https?:\/\/(www\.)?/, "")}</External></span> : null}<span className="block whitespace-nowrap text-muted-foreground">{formatDate(e.retrieved_at)}</span></Td>
                  <Td className="whitespace-nowrap">
                    <Status value={e.verification} label={VERIFICATION[e.verification]} />
                    <span className="block text-muted-foreground">{CONFIDENCE[e.confidence]} confidence</span>
                    {e.verifier_email ? <span className="block text-muted-foreground">by <bdi>{personName(e.verifier_name, e.verifier_email)}</bdi></span> : null}
                    {editable ? (
                      <span className="mt-1 flex gap-1">
                        {e.verification === "unverified" ? (
                          <>
                            <ActionButton size="sm" variant="outline" aria-label={`Verify evidence ${i + 1}`} action={judgeEvidenceAction.bind(null, companyId, e.id, "verified")} success="Marked as verified">Verify</ActionButton>
                            <ActionButton size="sm" variant="outline" aria-label={`Dispute evidence ${i + 1}`} action={judgeEvidenceAction.bind(null, companyId, e.id, "disputed")} success="Marked as disputed. The score no longer uses it">Dispute</ActionButton>
                          </>
                        ) : <ActionButton size="sm" variant="ghost" aria-label={`Undo the check on evidence ${i + 1}`} action={judgeEvidenceAction.bind(null, companyId, e.id, "unverified")} success="Check removed">Undo</ActionButton>}
                      </span>
                    ) : null}
                  </Td>
                </tr>
              );
            })}</tbody>
          </Table>
        </TableWrap>
      ) : <Empty title="No evidence recorded" />}
    </Section>
  );
}

/** The first of January may stand for a whole year, so only the year is claimed. */
const formatMonth = (date: Date) => date.getMonth() === 0 && date.getDate() === 1 ? String(date.getFullYear()) : new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" }).format(date);

export function ResearchSection({ companyId, research, problems, hasWebsite, editable, researchedAt }: {
  companyId: string; research: Awaited<ReturnType<typeof getResearch>>; problems: string[]; hasWebsite: boolean; editable: boolean; researchedAt: Date | null;
}) {
  const run = research?.run;
  const active = run?.status === "queued" || run?.status === "running";
  const suspicious = research?.pages.some((p) => p.suspicious);
  // eslint-disable-next-line react-hooks/purity -- A server component renders once for each request.
  const stale = researchedAt !== null && Date.now() - researchedAt.getTime() > STALE_MS;
  return (
    <Section title="Website research">
      <AutoRefresh active={active} />
      <Panel className="grid gap-3 p-4">
        {!run ? <p className="text-muted-foreground">{hasWebsite ? "Nobody has researched this website yet. Research reads a few of its pages and collects quoted evidence." : "Add the company's website to research it."}</p> : (
          <div>
            <p className="flex flex-wrap justify-between gap-x-3"><Status value={run.status} label={RUN_STATUS_LABELS[run.status]} /><span className="text-muted-foreground">{formatDate(run.created_at)}</span></p>
            {active && research.job ? (
              <p className="text-muted-foreground" role="status">{research.job.cancel_requested_at ? "Cancelling…" : research.job.status === "retrying" ? `Waiting to try again. ${research.job.error_message ?? ""}` : run.status === "queued" ? "Waiting for the worker" : `Step ${research.job.progress_done} of ${research.job.progress_total}`}</p>
            ) : null}
            {run.error_message ? <p className={run.status === "failed" ? "text-destructive" : "text-muted-foreground"}>{run.error_message}</p> : null}
            {run.extracted_at ? <p className="text-muted-foreground">{count(run.claims_kept, "claim")} kept{run.claims_rejected ? `, ${run.claims_rejected} dropped because the page did not back them` : ""}</p> : null}
            <p className="text-muted-foreground">{TRIGGER_LABELS[run.trigger]}{run.requester_email ? <> by <bdi>{personName(run.requester_name, run.requester_email)}</bdi></> : null}, cost about {formatUsd(research.cost)}</p>
          </div>
        )}
        {suspicious ? <Notice title="A page contains text aimed at AI tools">Claims from it are kept at low confidence. Check them yourself.</Notice> : null}
        {stale && !active ? <p className="text-warning">This research is more than 90 days old.</p> : null}
        {research?.pages.length ? (
          <details>
            <summary className="cursor-pointer font-medium">{count(research.pages.length, "page")}</summary>
            <ul className="mt-1 grid gap-1.5">{research.pages.map((p) => (
              <li key={p.id}><span className="flex justify-between gap-3"><External href={p.url}>{PAGE_KIND_LABELS[p.kind]}</External><Status value={p.status} label={PAGE_STATUS_LABELS[p.status]} /></span>{p.error_message ? <span className="text-muted-foreground">{p.error_message}</span> : null}</li>
            ))}</ul>
          </details>
        ) : null}
        {problems.length ? <p className="text-muted-foreground">Research is not configured. {problems.join(" ")}</p> : null}
        {active && research ? (research.mine ? <ActionButton variant="outline" disabled={research.job?.cancel_requested_at != null} action={cancelResearchAction.bind(null, research.run.id)} success="Cancelling">Cancel research</ActionButton> : null)
          : research?.job?.status === "dead_letter" && research.mine && !problems.length ? <ActionButton action={retryJobAction.bind(null, research.job.id)} success="Trying again">Try again</ActionButton>
          : editable && hasWebsite && !problems.length ? (
            <ActionButton variant={run ? "outline" : "default"} action={researchCompanyAction.bind(null, companyId, false)} onConfirmRequired={researchCompanyAction.bind(null, companyId, true)}
              confirmRequiredTitle="Research this website again?" confirmRequiredButton="Research again" success="Research started">{run ? "Research again" : "Research website"}</ActionButton>
          ) : null}
      </Panel>
    </Section>
  );
}
