import { approveDraftAction, checkEmailAction, discardDraftAction, findContactsAction, setTaskStatusAction } from "@/app/actions/sales";
import { ActionButton } from "@/components/app/action-button";
import { AutoRefresh } from "@/components/app/client-bits";
import { Empty, External, Notice, Panel, Section, Status } from "@/components/app/page";
import { isDecisionRole, linkedinCompanySearch, linkedinPeopleSearch } from "@/domain/contacts";
import {
  CHANNEL_LABELS, CONTACT_ORIGIN_LABELS, DRAFT_STATUS_LABELS, EMAIL_CHECK_LABELS, EMAIL_ORIGIN_LABELS, EMAIL_STATUS_LABELS, FIELD_LABELS, LAWFUL_BASIS_LABELS, RUN_STATUS_LABELS,
} from "@/domain/labels";
import { CALLING_RULE, CHANNELS, mailtoHref, obstacles, OUTCOMES, type Channel } from "@/domain/outreach";
import { personName } from "@/lib/format";
import type { Translator } from "@/lib/i18n";
import { getT } from "@/app/locale";
import type { getSalesView } from "@/server/services/outreach";
import { ContactDialog, DraftDialog, EditDraft, RecordOutreach, RemoveContact, TaskDialog } from "./sales-forms";

type View = Awaited<ReturnType<typeof getSalesView>>;
type Contact = View["contacts"][number];
type Evidence = { id: string; field: string; value: string };

const contactName = (t: Translator, c: { full_name: string | null; job_title: string | null; email?: string | null }) =>
  c.full_name ?? (c.job_title ? t("Unnamed {title}", { title: c.job_title }) : c.email ?? t("Unnamed contact"));
const comma = (t: Translator) => (t.locale === "ar" ? "، " : ", ");

/** The channels this person may be approached on now. The server checks again. */
function reachable(c: Contact): Channel[] {
  const recipient = { email: c.email, emailStatus: c.email_status, phone: c.phone, linkedinUrl: c.linkedin_url, lawfulBasis: c.lawful_basis };
  const blocked = (ch: Channel) => (ch === "email" ? c.email_suppressed : ch === "phone" || ch === "whatsapp" ? c.phone_suppressed : c.email_suppressed ?? c.phone_suppressed);
  return CHANNELS.filter((ch) => !blocked(ch) && !obstacles(ch, recipient).length);
}

const digits = (phone: string) => phone.replace(/[^\d]/g, "");

function EmailLine({ c, t }: { c: Contact; t: Translator }) {
  if (!c.email) return null;
  return (
    <p className="break-all">
      <bdi dir="ltr">{c.email}</bdi> <Status value={c.email_status === "invalid" ? "failed" : c.email_status} label={t(EMAIL_STATUS_LABELS[c.email_status])} />
      <span className="block text-muted-foreground">
        {c.email_origin ? t(EMAIL_ORIGIN_LABELS[c.email_origin as keyof typeof EMAIL_ORIGIN_LABELS]) : null}
        {c.email_check && c.email_checked_at ? `. ${t("Checked {date}: {result}", { date: t.date(c.email_checked_at), result: ((label) => (t.locale === "en" ? label.toLowerCase() : label))(t(EMAIL_CHECK_LABELS[c.email_check as keyof typeof EMAIL_CHECK_LABELS])) })}` : ""}
      </span>
    </p>
  );
}

export async function ContactsSection({ companyId, companyName, view, editable, claims, searchProblems, checkProblem, titles, hasDomain, callingNow }: {
  companyId: string; companyName: string; view: View; editable: boolean; claims: boolean; searchProblems: string[]; checkProblem: string | null; titles: string[]; hasDomain: boolean; callingNow: boolean;
}) {
  const t = await getT();
  const { contacts, search } = view;
  const searching = search?.status === "queued" || search?.status === "running";
  const checking = contacts.some((c) => c.checking);
  return (
    <Section title={t("Contacts")} action={editable ? <ContactDialog companyId={companyId} claims={claims} /> : null}>
      <AutoRefresh active={searching || checking} />
      {contacts.length ? (
        <Panel><ul className="divide-y">{contacts.map((c) => {
          const stop = c.email_suppressed ?? c.phone_suppressed;
          return (
            <li key={c.id} className="grid gap-1 px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium"><bdi>{contactName(t, c)}</bdi>{isDecisionRole(c.job_title) ? <span className="ms-2 font-normal text-muted-foreground">{t("Decision-maker")}</span> : null}</p>
                  {c.full_name && c.job_title ? <p dir="auto">{c.job_title}{c.role_state === "confirmed" ? <span className="text-muted-foreground"> · {t("role confirmed")}</span> : null}</p> : null}
                </div>
                {editable ? (
                  <div className="flex gap-1">
                    <ContactDialog companyId={companyId} contact={{
                      id: c.id, fullName: c.full_name ?? "", jobTitle: c.job_title ?? "", email: c.email ?? "", phone: c.phone ?? "", linkedinUrl: c.linkedin_url ?? "", roleConfirmed: c.role_state === "confirmed",
                      lawfulBasis: c.lawful_basis, lawfulBasisNote: c.lawful_basis_note ?? "", notes: c.notes ?? "",
                    }} />
                    <RemoveContact companyId={companyId} contactId={c.id} name={contactName(t, c)} />
                  </div>
                ) : null}
              </div>
              {stop ? <p className="text-destructive">{c.email_suppressed && c.phone_suppressed ? t("Do not contact") : c.email_suppressed ? t("Do not contact by email") : t("Do not contact by phone")}: <span dir="auto">{t.message(stop)}</span></p> : null}
              <EmailLine c={c} t={t} />
              {c.phone ? (
                <p>{callingNow && !c.phone_suppressed ? <a href={`tel:${c.phone}`} className="text-primary underline underline-offset-2"><bdi dir="ltr">{c.phone}</bdi></a> : <bdi dir="ltr">{c.phone}</bdi>}
                  {!callingNow && !c.phone_suppressed ? <span className="text-muted-foreground"> · {t(CALLING_RULE)}</span> : null}</p>
              ) : null}
              {c.linkedin_url ? <p><External href={c.linkedin_url}>{t("LinkedIn profile")}</External></p> : null}
              <p className="text-muted-foreground">
                {c.lawful_basis === "not_assessed" ? <span className="text-warning">{t("Lawful basis not recorded")}</span> : <>{t(LAWFUL_BASIS_LABELS[c.lawful_basis])}{c.lawful_basis_note ? <>: <span dir="auto">{c.lawful_basis_note}</span></> : ""}{c.basis_by_email ? <>{comma(t)}{t("recorded by")} <bdi>{personName(c.basis_by_name, c.basis_by_email)}</bdi>{c.lawful_basis_set_at ? ` ${t("on {date}", { date: t.date(c.lawful_basis_set_at) })}` : ""}</> : null}</>}
              </p>
              <p className="text-muted-foreground">{t(CONTACT_ORIGIN_LABELS[c.origin])}{c.providers?.length ? ` (${t.join(c.providers)})` : ""}{comma(t)}{t("added {date}", { date: t.date(c.created_at) })}</p>
              {c.elsewhere ? <p className="text-warning">{t("The same email address is also a contact at")} <bdi>{c.elsewhere}</bdi>.</p> : null}
              {c.notes ? <p className="whitespace-pre-wrap" dir="auto">{c.notes}</p> : null}
              {c.checking ? <p className="text-muted-foreground" role="status">{t("Checking the email address…")}</p>
                : editable && c.email && c.email_status !== "verified" && !c.email_suppressed && !checkProblem ? (
                  <ActionButton variant="outline" size="sm" className="justify-self-start" action={checkEmailAction.bind(null, companyId, c.id)} success={t("Checking the address")}>{t("Check email")}</ActionButton>
                ) : null}
            </li>
          );
        })}</ul></Panel>
      ) : <Empty title={t("No contacts yet")}>{editable ? t("Add someone you know, or search for people at this company.") : null}</Empty>}

      <Panel className="mt-3 grid gap-2 p-4">
        {search ? (
          <div>
            <p className="flex flex-wrap justify-between gap-x-3"><span>{t("Contact search:")} <Status value={search.status} label={t(RUN_STATUS_LABELS[search.status])} /></span><span className="text-muted-foreground">{t.date(search.created_at)}</span></p>
            {searching ? <p className="text-muted-foreground" role="status">{search.status === "queued" ? t("Waiting for the worker") : t("Step {done} of {total}", { done: search.progress_done ?? 0, total: search.progress_total ?? 0 })}</p> : null}
            {search.finished_at ? <p className="text-muted-foreground">{t.count(search.added, "new contact")}{search.found > search.added ? comma(t) + t("{n} already known", { n: search.found - search.added }) : ""}. {t("Cost about {cost}.", { cost: t.usd(search.cost ?? 0) })}</p> : null}
            {search.error_message ? <p className={search.status === "failed" ? "text-destructive" : "text-muted-foreground"}>{t.message(search.error_message)}</p> : null}
          </div>
        ) : null}
        {searchProblems.length ? <p className="text-muted-foreground">{t("Contact search is not configured.")} {searchProblems.map((m) => t.message(m)).join(" ")}</p>
          : editable && !searching ? (hasDomain ? (
            <ActionButton variant="outline" className="justify-self-start" action={findContactsAction.bind(null, companyId)} success={t("Searching for contacts")}
              confirm={{ title: t("Search for contacts?"), body: <>{t("Apollo and Hunter are asked for people at this company. Each person revealed uses provider credits. Found addresses stay unverified until checked.")}{claims ? ` ${t("This makes the company yours.")}` : ""}</>, button: t("Search") }}>
              {search ? t("Search again") : t("Find contacts")}
            </ActionButton>
          ) : <p className="text-muted-foreground">{t("Add the company's own website to search for contacts.")}</p>) : null}
        <div>
          <p className="font-medium">{t("Search LinkedIn yourself")}</p>
          <p className="text-muted-foreground">{t("Opens LinkedIn in a new tab. Add anyone relevant here by hand.")}</p>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            <li><External href={linkedinCompanySearch(companyName)}>{t("The company")}</External></li>
            {titles.slice(0, 5).map((title) => <li key={title}><External href={linkedinPeopleSearch(`${title} ${companyName}`)}><bdi>{title}</bdi></External></li>)}
          </ul>
        </div>
      </Panel>
    </Section>
  );
}

export async function OutreachSection({ companyId, view, evidence, editable, claims, claudeProblem, callingNow }: {
  companyId: string; view: View; evidence: Evidence[]; editable: boolean; claims: boolean; claudeProblem: string | null; callingNow: boolean;
}) {
  const t = await getT();
  const { contacts, drafts, history } = view;
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const facts = new Map(evidence.map((e) => [e.id, e]));
  const options = contacts.map((c) => ({ id: c.id, name: contactName(t, c), channels: reachable(c) }));
  const writing = drafts.some((d) => d.writing);
  return (
    <Section title={t("Outreach")} action={editable ? <div className="flex gap-2"><RecordOutreach companyId={companyId} contacts={options} callingNow={callingNow} /><DraftDialog companyId={companyId} contacts={options} claude={claudeProblem} claims={claims} /></div> : null}>
      <AutoRefresh active={writing} />
      {drafts.length ? (
        <Panel className="mb-3"><ul className="divide-y">{drafts.map((d) => {
          const to = d.contact_id ? byId.get(d.contact_id) : null;
          const used = d.evidence.flatMap((e) => facts.get(e) ?? []);
          return (
            <li key={d.id} className="grid gap-2 px-4 py-3">
              <p className="flex flex-wrap justify-between gap-x-3">
                <span><span className="font-medium">{t(CHANNEL_LABELS[d.channel])}</span> {t("to")} <bdi>{to ? contactName(t, to) : t("the company")}</bdi></span>
                <span>{d.writing ? <Status value="running" label={t("Claude is writing")} /> : <Status value={d.sent_at ? "done" : d.status === "approved" ? "accepted" : d.status} label={d.sent_at ? t("Sent {date}", { date: t.date(d.sent_at) }) : t(DRAFT_STATUS_LABELS[d.status])} />}</span>
              </p>
              <p className="text-muted-foreground" dir="auto">{d.purpose}</p>
              {d.error_message ? <p className="text-destructive">{t.message(d.error_message)}</p> : null}
              {d.body ? (
                <div className="rounded-xl border bg-white/70 p-3">
                  {d.subject ? <p className="mb-2 font-medium" dir="auto">{d.subject}</p> : null}
                  <p className="whitespace-pre-wrap" dir="auto">{d.body}</p>
                </div>
              ) : null}
              {used.length ? (
                <details><summary className="cursor-pointer text-muted-foreground">{t("Based on {evidence}", { evidence: t.count(used.length, "piece of evidence", "pieces of evidence") })}</summary>
                  <ul className="mt-1 list-disc ps-5">{used.map((e) => <li key={e.id}>{t(FIELD_LABELS[e.field] ?? e.field)}: <bdi>{e.value}</bdi></li>)}</ul>
                </details>
              ) : null}
              <p className="text-muted-foreground">
                {d.model ? t("Drafted by Claude") : t("Written")}{d.author_email ? <> {t("for")} <bdi>{personName(d.author_name, d.author_email)}</bdi></> : null}{comma(t)}{t.dateTime(d.created_at)}
                {d.status === "approved" && d.reviewer_email ? <>. {t("Approved by")} <bdi>{personName(d.reviewer_name, d.reviewer_email)}</bdi>{d.reviewed_at ? `${comma(t)}${t.dateTime(d.reviewed_at)}` : ""}</> : null}
              </p>
              {editable && !d.writing && d.status !== "rejected" ? (
                <div className="flex flex-wrap gap-2">
                  {d.status === "draft" && d.body ? (
                    <ActionButton size="sm" action={approveDraftAction.bind(null, d.id)} success={t("Approved. Send it from your own account, then record it.")}
                      confirm={{ title: t("Approve this message?"), body: t("You have read it, every statement in it is true, and it may go to this person. Nothing is sent by the app."), button: t("Approve") }}>{t("Approve")}</ActionButton>
                  ) : null}
                  {d.status === "approved" && !d.sent_at && to ? <SendLinks channel={d.channel} contact={to} subject={d.subject} body={d.body} callingNow={callingNow} t={t} /> : null}
                  {d.status === "approved" && !d.sent_at ? <RecordOutreach companyId={companyId} contacts={options} draft={{ id: d.id, contactId: d.contact_id, channel: d.channel }} label={t("Record as sent")} callingNow={callingNow} /> : null}
                  {!d.sent_at ? <EditDraft draftId={d.id} channel={d.channel} subject={d.subject ?? ""} body={d.body} /> : null}
                  {!d.sent_at ? <ActionButton variant="ghost" size="sm" action={discardDraftAction.bind(null, d.id)} success={t("Draft discarded")}>{t("Discard")}</ActionButton> : null}
                </div>
              ) : null}
            </li>
          );
        })}</ul></Panel>
      ) : null}
      {history.length ? (
        <Panel><ol className="divide-y">{history.map((h) => (
          <li key={h.id} className="px-4 py-2.5">
            <p><span className="font-medium">{t(CHANNEL_LABELS[h.channel])}</span>{h.full_name || h.job_title ? <> {t("with")} <bdi>{contactName(t, { full_name: h.full_name, job_title: h.job_title })}</bdi></> : null}: {t(OUTCOMES[h.outcome as keyof typeof OUTCOMES] ?? h.outcome)}</p>
            {h.notes ? <p className="whitespace-pre-wrap" dir="auto">{h.notes}</p> : null}
            <p className="text-muted-foreground"><bdi>{personName(h.performer_name, h.performer_email)}</bdi> · {t.dateTime(h.performed_at)}</p>
          </li>
        ))}</ol></Panel>
      ) : !drafts.length ? <Empty title={t("No outreach yet")}>{editable ? t("Draft a message, approve it, send it from your own account, then record it.") : null}</Empty> : null}
    </Section>
  );
}

/** Opens the salesperson's own app. The app never sends. */
function SendLinks({ channel, contact, subject, body, callingNow, t }: { channel: Channel; contact: Contact; subject: string | null; body: string; callingNow: boolean; t: Translator }) {
  const link = "inline-flex h-8 items-center rounded-[10px] border border-white bg-white/75 px-3 text-[0.8rem] font-medium shadow-xs ring-1 ring-black/5 hover:bg-white max-md:h-9";
  if (channel === "email" && contact.email) return <a className={link} href={mailtoHref(contact.email, subject, body)}>{t("Open in my email")}</a>;
  if (channel === "phone" && contact.phone) return callingNow ? <a className={link} href={`tel:${contact.phone}`}>{t("Call")}&nbsp;<bdi dir="ltr">{contact.phone}</bdi></a> : <span className="text-muted-foreground">{t(CALLING_RULE)}</span>;
  if (channel === "whatsapp" && contact.phone) return <a className={link} href={`https://wa.me/${digits(contact.phone)}?text=${encodeURIComponent(body)}`} target="_blank" rel="noopener noreferrer">{t("Open in WhatsApp")}</a>;
  if (channel === "linkedin" && contact.linkedin_url) return <a className={link} href={contact.linkedin_url} target="_blank" rel="noopener noreferrer">{t("Open their profile")}</a>;
  return null;
}

export async function TasksSection({ companyId, view, editable, members, me }: { companyId: string; view: View; editable: boolean; members: { id: string; name: string }[]; me: string }) {
  const t = await getT();
  const { tasks, contacts } = view;
  return (
    <Section title={t("Tasks")} action={editable ? <TaskDialog companyId={companyId} contacts={contacts.map((c) => ({ id: c.id, name: contactName(t, c) }))} members={members} me={me} /> : null}>
      {tasks.length ? (
        <Panel><ul className="divide-y">{tasks.map((task) => {
          // eslint-disable-next-line react-hooks/purity -- A server component renders once for each request.
          const late = task.status === "open" && task.due_at && task.due_at.getTime() < Date.now() - 86_400_000;
          const mine = task.assigned_to === me;
          return (
            <li key={task.id} className="grid gap-1 px-4 py-2.5">
              <p className={task.status === "open" ? "font-medium" : "text-muted-foreground line-through"} dir="auto">{task.title}</p>
              <p className="text-muted-foreground">
                {task.due_at ? <span className={late ? "text-destructive" : undefined}>{t("Due {date}", { date: t.date(task.due_at) })}</span> : t("No date")}
                {task.assignee_email && !mine ? <> · <bdi>{personName(task.assignee_name, task.assignee_email)}</bdi></> : null}
                {task.contact_name ? <> · <bdi>{task.contact_name}</bdi></> : null}
              </p>
              {task.notes ? <p className="whitespace-pre-wrap" dir="auto">{task.notes}</p> : null}
              {(mine || editable) ? (
                <div className="flex gap-2">
                  {task.status === "open" ? <>
                    <ActionButton size="sm" variant="outline" action={setTaskStatusAction.bind(null, task.id, "done")} success={t("Task done")}>{t.in("button", "Done")}</ActionButton>
                    <ActionButton size="sm" variant="ghost" action={setTaskStatusAction.bind(null, task.id, "cancelled")} success={t("Task cancelled")}>{t("Cancel task")}</ActionButton>
                  </> : <ActionButton size="sm" variant="ghost" action={setTaskStatusAction.bind(null, task.id, "open")} success={t("Task reopened")}>{t("Reopen")}</ActionButton>}
                </div>
              ) : null}
            </li>
          );
        })}</ul></Panel>
      ) : <Empty title={t("No tasks")} />}
    </Section>
  );
}

/** Says who is working a company, so that two people do not approach it unknowingly. */
export async function WorkingNotice({ owner, mine, manager, contacted }: { owner: string | null; mine: boolean; manager: boolean; contacted: Date | null }) {
  const t = await getT();
  if (!owner) return <Notice tone="neutral" title={t("Nobody is working this company")}>{t("Adding a contact, a draft or a task makes it yours, so colleagues can see you are on it.")}</Notice>;
  if (mine) return null;
  return (
    <Notice title={t("{name} is working this company", { name: owner })}>
      {contacted ? `${t("Last contact {date}.", { date: t.date(contacted) })} ` : ""}{manager ? t("As a manager you can still act here. Coordinate with them first.") : t("You can read it, but only they can contact people here. Ask a manager to reassign it.")}
    </Notice>
  );
}
