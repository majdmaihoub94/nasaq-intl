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
import { personName } from "@/lib/format";
import type { Translator, Locale } from "@/lib/i18n";
import { getT } from "@/app/locale";
import type { getCompany } from "@/server/services/companies";
import type { getResearch } from "@/server/services/research";
import { AddEvidence } from "./research-forms";

type Data = NonNullable<Awaited<ReturnType<typeof getCompany>>>;
type Evidence = Data["evidence"];

const CONFIDENCE = { high: "High confidence", medium: "Medium confidence", low: "Low confidence" } as const;
const VERIFICATION = { verified: "Verified", unverified: "Not verified", disputed: "Disputed" } as const;
const STALE_MS = 90 * 24 * 60 * 60_000;

/** Links a statement to the numbered rows of the evidence table. */
function Cites({ ids, evidence, t }: { ids: string[]; evidence: Evidence; t: Translator }) {
  const numbers = ids.map((id) => evidence.findIndex((e) => e.id === id) + 1).filter((n) => n > 0);
  if (!numbers.length) return <span className="text-muted-foreground"> {t("(its source has since been replaced)")}</span>;
  return <span className="whitespace-nowrap text-muted-foreground"> [{numbers.map((n, i) => <span key={n}>{i ? (t.locale === "ar" ? "، " : ", ") : ""}<a href={`#evidence-${n}`} className="text-primary underline underline-offset-2" aria-label={t("Evidence {n}", { n })}>{n}</a></span>)}]</span>;
}

type Point = { text: string; evidence: string[] };

export async function IntelligenceSection({ intelligence, evidence, latestRunId }: { intelligence: NonNullable<Data["intelligence"]>; evidence: Evidence; latestRunId: string | null }) {
  const t = await getT();
  const { content } = intelligence;
  const disputed = new Set(evidence.filter((e) => e.verification === "disputed").map((e) => e.id));
  const sound = <T extends Point>(points: T[]) => points.filter((p) => !p.evidence.some((id) => disputed.has(id)));
  const all = [...content.angle, ...content.summary, ...content.signals, ...content.relevance, ...content.services, ...content.approach, ...content.offer];
  const hidden = all.length - sound(all).length;
  const points = (items: Point[]) => (
    <ul className="grid gap-1">{sound(items).map((p) => <li key={p.text}><span dir="auto">{p.text}</span><Cites ids={p.evidence} evidence={evidence} t={t} /></li>)}</ul>
  );
  const plain = (items: React.ReactNode[]) => <ul className="grid list-disc gap-1 ps-4">{items.map((item, i) => <li key={i} dir="auto">{item}</li>)}</ul>;
  const main: [string, React.ReactNode][] = [
    [t("Recent signals"), sound(content.signals).length ? points(content.signals) : null],
    [t("Why it is relevant"), sound(content.relevance).length ? points(content.relevance) : null],
    [t("Suitable services"), sound(content.services).length ? (
      <ul className="grid gap-1">{sound(content.services).map((s) => <li key={s.service}><span className="font-medium">{t(SERVICE_NAMES[s.service])}.</span> <span dir="auto">{s.text}</span><Cites ids={s.evidence} evidence={evidence} t={t} /></li>)}</ul>
    ) : null],
    [t("Who to approach"), sound(content.approach).length ? points(content.approach) : null], [t("What to offer"), sound(content.offer).length ? points(content.offer) : null],
    [t("Next action"), content.nextAction ? <p dir="auto">{content.nextAction}</p> : null],
  ];
  const objections = content.objections.map((o) => (typeof o === "string" ? o : <><span className="font-medium">{o.objection}</span><span className="block text-muted-foreground">{o.response}</span></>));
  const more: [string, React.ReactNode[]][] = [[t("Questions to ask"), content.questions], [t("Likely objections"), objections], [t("Risks and unknowns"), content.risks]];
  const shownMore = more.filter(([, items]) => items.length);
  const moreTitles = shownMore.map(([title]) => title);
  return (
    <Section title={t("Summary")}>
      <Panel className="p-4">
        {latestRunId && intelligence.research_run_id && intelligence.research_run_id !== latestRunId ? <p className="mb-3 text-muted-foreground">{t("Written before the latest research, so parts may be out of date.")}</p> : null}
        {sound(content.angle).length ? <div className="mb-4 rounded-lg border-s-4 border-primary bg-primary/5 px-3 py-2"><p className="font-medium">{t("Why now")}</p>{points(content.angle)}</div> : null}
        {sound(content.summary).length ? <div className="mb-4">{points(content.summary)}</div> : null}
        <dl className="grid gap-3">{main.map(([title, body]) => (
          <div key={title}><dt className="font-medium">{title}</dt><dd>{body ?? <span className="text-muted-foreground">{t("The evidence does not say.")}</span>}</dd></div>
        ))}</dl>
        {shownMore.length ? (
          <details className="mt-3 border-t pt-3">
            <summary className="cursor-pointer font-medium">{t.locale === "en" ? moreTitles.map((x, i) => (i ? x.toLowerCase() : x)).join(", ") : t.join(moreTitles)}</summary>
            <dl className="mt-2 grid gap-3">{shownMore.map(([title, items]) => <div key={title}><dt className="font-medium">{title}</dt><dd>{plain(items)}</dd></div>)}</dl>
          </details>
        ) : null}
        <p className="mt-3 border-t pt-3 text-muted-foreground">
          {t("Written by Claude on {date} from the evidence below. Numbers link to it. Check before you rely on it.", { date: t.date(intelligence.created_at) })}{hidden ? ` ${t("{statements} hidden because the evidence was disputed.", { statements: t.count(hidden, "statement") })}` : ""}
        </p>
      </Panel>
    </Section>
  );
}

function Breakdown({ title, rows, evidence, t }: { title: string; rows: NonNullable<Data["score"]>["breakdown"]["fit"]; evidence: Evidence; t: Translator }) {
  return (
    <Table aria-label={title}>
      <thead><tr><Th>{title}</Th><Th>{t("Evidence")}</Th><Th className="text-end">{t("Points")}</Th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.key}>
          <Td>{t(FACTOR_LABELS[r.key] ?? r.key)}</Td>
          <Td className={r.state === "unknown" ? "text-muted-foreground" : undefined}>{t(FACTOR_STATE_LABELS[r.state])}{r.evidence.length ? <Cites ids={r.evidence} evidence={evidence} t={t} /> : null}</Td>
          <Td className="text-end tabular-nums">{t("{points} of {weight}", { points: Math.round(r.points * 10) / 10, weight: r.weight })}</Td>
        </tr>
      ))}</tbody>
    </Table>
  );
}

/** Readiness rests on evidence, on contacts and on recorded replies. Names each that still exists. */
function ReadinessCites({ ids, evidence, people, replies, t }: { ids: string[]; evidence: Evidence; people: Map<string, string>; replies: Set<string>; t: Translator }) {
  const named = ids.flatMap((id) => people.get(id) ?? []);
  const answered = ids.filter((id) => replies.has(id)).length;
  const numbered = ids.some((id) => evidence.some((e) => e.id === id));
  if (!named.length && !answered && !numbered) return <span className="text-muted-foreground"> {t("(its source has since been removed)")}</span>;
  return (
    <>
      {numbered ? <Cites ids={ids} evidence={evidence} t={t} /> : null}
      {named.length ? <span className="text-muted-foreground"> · <bdi>{t.join(named.slice(0, 3))}</bdi>{named.length > 3 ? ` ${t("and {n} more", { n: named.length - 3 })}` : ""}</span> : null}
      {answered ? <span className="text-muted-foreground"> · {answered === 1 ? t("a recorded reply") : t.count(answered, "recorded reply", "recorded replies")}</span> : null}
    </>
  );
}

export async function ScoreSection({ score, evidence, people = new Map(), replies = new Set() }: { score: NonNullable<Data["score"]>; evidence: Evidence; people?: Map<string, string>; replies?: Set<string> }) {
  const t = await getT();
  const { breakdown: b } = score;
  const percent = (n: number) => `${Math.round(n * 100)}%`;
  const tiles: [string, number, string][] = [
    [t("Priority"), Math.round(score.overall_priority), t("{percent} of evidence known", { percent: percent(score.evidence_coverage) })], [t("Company fit"), score.company_fit, t("{percent} known", { percent: percent(b.fitCoverage) })],
    [t("Buying intent"), score.buying_intent, t("{percent} known", { percent: percent(b.intentCoverage) })], [t("Contact readiness"), score.contact_readiness, t("{done} of {total} confirmed", { done: b.readiness.filter((r) => r.state === "yes").length, total: b.readiness.length })],
  ];
  return (
    <Section title={t("Scores")}>
      <Panel>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-t-2xl bg-border/70 sm:grid-cols-4">{tiles.map(([label, value, note]) => (
          <div key={label} className="bg-white/80 px-4 py-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd><span className="text-2xl font-semibold tracking-tight text-primary tabular-nums">{value}</span><span className="block text-muted-foreground">{note}</span></dd></div>
        ))}</dl>
        <details className="border-t">
          <summary className="cursor-pointer px-4 py-2.5 font-medium">{t("How this was worked out")}</summary>
          <div className="grid gap-4 border-t p-4">
            <p className="max-w-prose text-muted-foreground">
              {b.confidence
                ? t("Calculated with version {version} of the scoring rules, from evidence of {confidence} overall confidence.", { version: score.rule_version, confidence: t.in("confidence", b.confidence) })
                : t("Calculated with version {version} of the scoring rules.", { version: score.rule_version })}{" "}
              {t("Unknown means no evidence either way, not a point against the company. Missing contacts do not lower the priority.")}
            </p>
            <Breakdown title={t("Company fit")} rows={b.fit} evidence={evidence} t={t} />
            <Breakdown title={t("Buying intent")} rows={b.intent} evidence={evidence} t={t} />
            <Table aria-label={t("Contact readiness")}>
              <thead><tr><Th>{t("Contact readiness")}</Th><Th>{t("Evidence")}</Th></tr></thead>
              <tbody>{b.readiness.map((r) => (
                <tr key={r.key}><Td>{t(READINESS_LABELS[r.key] ?? r.key)}</Td><Td className={r.state === "yes" ? undefined : "text-muted-foreground"}>{t({ yes: "Yes", no: "No", unknown: "Unknown" }[r.state])}{r.state === "yes" && r.evidence.length ? <ReadinessCites ids={r.evidence} evidence={evidence} people={people} replies={replies} t={t} /> : null}</Td></tr>
              ))}</tbody>
            </Table>
          </div>
        </details>
      </Panel>
    </Section>
  );
}

export async function EvidenceSection({ companyId, evidence, editable, kinds }: { companyId: string; evidence: Evidence; editable: boolean; kinds: { value: string; label: string }[] }) {
  const t = await getT();
  const lower = (text: string) => (t.locale === "en" ? text.toLowerCase() : text);
  return (
    <Section title={t("Evidence")} action={editable ? <AddEvidence id={companyId} kinds={kinds} /> : undefined}>
      {evidence.length ? (
        <TableWrap label={t("Evidence")}>
          <Table>
            <thead><tr><Th className="pe-0">{t("No.")}</Th><Th>{t("Claim")}</Th><Th>{t("Source")}</Th><Th>{t("Check")}</Th></tr></thead>
            <tbody>{evidence.map((e, i) => {
              const emirate = e.field === "emirate" ? parseEmirate(e.value) : null;
              const meaning = [
                e.factor && e.strength ? `${t(STRENGTH_LABELS[e.strength])}: ${lower(t(FACTOR_LABELS[e.factor]!))}` : null,
                e.project_stage ? lower(t(PROJECT_STAGE_LABELS[e.project_stage])) : null, e.stated_on ? t("dated {date}", { date: formatMonth(e.stated_on, t.locale) }) : null,
              ].filter((m) => m !== null);
              return (
                <tr key={e.id} id={`evidence-${i + 1}`} className="scroll-mt-4 target:bg-accent">
                  <Td className="pe-0 text-muted-foreground tabular-nums">{i + 1}</Td>
                  <Td className="max-w-md min-w-52">
                    <span className="text-muted-foreground">{t(FIELD_LABELS[e.field] ?? e.field)}: </span><bdi>{emirate ? EMIRATE_NAMES[emirate][t.locale] : e.value}</bdi>
                    {e.supporting_text && e.supporting_text !== e.value ? <span className="block text-muted-foreground">{e.origin === "website" || e.origin === "public_web" ? <q dir="auto">{e.supporting_text}</q> : <bdi>{e.supporting_text}</bdi>}</span> : null}
                    {meaning.length ? <span className="block">{t.join(meaning)}</span> : null}
                  </Td>
                  <Td>{t(ORIGIN_LABELS[e.origin])}{e.source_url ? <span className="block max-w-40 truncate"><External href={e.source_url}><bdi dir="ltr">{e.source_url.replace(/^https?:\/\/(www\.)?/, "")}</bdi></External></span> : null}<span className="block whitespace-nowrap text-muted-foreground">{t.date(e.retrieved_at)}</span></Td>
                  <Td className="whitespace-nowrap">
                    <Status value={e.verification} label={t(VERIFICATION[e.verification])} />
                    <span className="block text-muted-foreground">{t(CONFIDENCE[e.confidence])}</span>
                    {e.verifier_email ? <span className="block text-muted-foreground">{t("by")} <bdi>{personName(e.verifier_name, e.verifier_email)}</bdi></span> : null}
                    {editable ? (
                      <span className="mt-1 flex gap-1">
                        {e.verification === "unverified" ? (
                          <>
                            <ActionButton size="sm" variant="outline" aria-label={t("Verify evidence {n}", { n: i + 1 })} action={judgeEvidenceAction.bind(null, companyId, e.id, "verified")} success={t("Marked as verified")}>{t("Verify")}</ActionButton>
                            <ActionButton size="sm" variant="outline" aria-label={t("Dispute evidence {n}", { n: i + 1 })} action={judgeEvidenceAction.bind(null, companyId, e.id, "disputed")} success={t("Marked as disputed. The score no longer uses it")}>{t("Dispute")}</ActionButton>
                          </>
                        ) : <ActionButton size="sm" variant="ghost" aria-label={t("Undo the check on evidence {n}", { n: i + 1 })} action={judgeEvidenceAction.bind(null, companyId, e.id, "unverified")} success={t("Check removed")}>{t("Undo")}</ActionButton>}
                      </span>
                    ) : null}
                  </Td>
                </tr>
              );
            })}</tbody>
          </Table>
        </TableWrap>
      ) : <Empty title={t("No evidence recorded")} />}
    </Section>
  );
}

/** The first of January may stand for a whole year, so only the year is claimed. */
const formatMonth = (date: Date, locale: Locale) => date.getMonth() === 0 && date.getDate() === 1 ? String(date.getFullYear()) : new Intl.DateTimeFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-GB", { month: "short", year: "numeric" }).format(date);

export async function ResearchSection({ companyId, research, problems, hasWebsite, editable, researchedAt }: {
  companyId: string; research: Awaited<ReturnType<typeof getResearch>>; problems: string[]; hasWebsite: boolean; editable: boolean; researchedAt: Date | null;
}) {
  const t = await getT();
  const run = research?.run;
  const active = run?.status === "queued" || run?.status === "running";
  const suspicious = research?.pages.some((p) => p.suspicious);
  // eslint-disable-next-line react-hooks/purity -- A server component renders once for each request.
  const stale = researchedAt !== null && Date.now() - researchedAt.getTime() > STALE_MS;
  return (
    <Section title={t("Website research")}>
      <AutoRefresh active={active} />
      <Panel className="grid gap-3 p-4">
        {!run ? <p className="text-muted-foreground">{hasWebsite ? t("Nobody has researched this website yet. Research reads a few of its pages and collects quoted evidence.") : t("Add the company's website to research it.")}</p> : (
          <div>
            <p className="flex flex-wrap justify-between gap-x-3"><Status value={run.status} label={t(RUN_STATUS_LABELS[run.status])} /><span className="text-muted-foreground">{t.date(run.created_at)}</span></p>
            {active && research.job ? (
              <p className="text-muted-foreground" role="status">{research.job.cancel_requested_at ? t("Cancelling…") : research.job.status === "retrying" ? `${t("Waiting to try again.")} ${research.job.error_message ? t.message(research.job.error_message) : ""}` : run.status === "queued" ? t("Waiting for the worker") : t("Step {done} of {total}", { done: research.job.progress_done, total: research.job.progress_total })}</p>
            ) : null}
            {run.error_message ? <p className={run.status === "failed" ? "text-destructive" : "text-muted-foreground"}>{t.message(run.error_message)}</p> : null}
            {run.extracted_at ? <p className="text-muted-foreground">{t("{claims} kept", { claims: t.count(run.claims_kept, "claim") })}{run.claims_rejected ? (t.locale === "ar" ? "، " : ", ") + t("{n} dropped because the page did not back them", { n: run.claims_rejected }) : ""}</p> : null}
            <p className="text-muted-foreground">{t(TRIGGER_LABELS[run.trigger])}{run.requester_email ? <> {t("by")} <bdi>{personName(run.requester_name, run.requester_email)}</bdi></> : null}{t.locale === "ar" ? "، " : ", "}{t("cost about {cost}", { cost: t.usd(research.cost) })}</p>
          </div>
        )}
        {suspicious ? <Notice title={t("A page contains text aimed at AI tools")}>{t("Claims from it are kept at low confidence. Check them yourself.")}</Notice> : null}
        {stale && !active ? <p className="text-warning">{t("This research is more than 90 days old.")}</p> : null}
        {research?.pages.length ? (
          <details>
            <summary className="cursor-pointer font-medium">{t.count(research.pages.length, "page")}</summary>
            <ul className="mt-1 grid gap-1.5">{research.pages.map((p) => (
              <li key={p.id}><span className="flex justify-between gap-3"><External href={p.url}>{t(PAGE_KIND_LABELS[p.kind])}{p.kind === "social" || p.kind === "web_mention" ? <span className="text-muted-foreground"> · <bdi dir="ltr">{p.url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]}</bdi></span> : null}</External><Status value={p.status} label={t(PAGE_STATUS_LABELS[p.status])} /></span>{p.error_message ? <span className="text-muted-foreground">{t.message(p.error_message)}</span> : null}</li>
            ))}</ul>
          </details>
        ) : null}
        {problems.length ? <p className="text-muted-foreground">{t("Research is not configured.")} {problems.map((m) => t.message(m)).join(" ")}</p> : null}
        {active && research ? (research.mine ? <ActionButton variant="outline" disabled={research.job?.cancel_requested_at != null} action={cancelResearchAction.bind(null, research.run.id)} success={t("Cancelling")}>{t("Cancel research")}</ActionButton> : null)
          : research?.job?.status === "dead_letter" && research.mine && !problems.length ? <ActionButton action={retryJobAction.bind(null, research.job.id)} success={t("Trying again")}>{t("Try again")}</ActionButton>
          : editable && hasWebsite && !problems.length ? (
            <ActionButton variant={run ? "outline" : "default"} action={researchCompanyAction.bind(null, companyId, false)} onConfirmRequired={researchCompanyAction.bind(null, companyId, true)}
              confirmRequiredTitle={t("Research this website again?")} confirmRequiredButton={t("Research again")} success={t("Research started")}>{run ? t("Research again") : t("Research website")}</ActionButton>
          ) : null}
      </Panel>
    </Section>
  );
}
