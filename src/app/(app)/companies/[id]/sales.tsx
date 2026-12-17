import { approveDraftAction, checkEmailAction, discardDraftAction, findContactsAction, setTaskStatusAction } from "@/app/actions/sales";
import { ActionButton } from "@/components/app/action-button";
import { AutoRefresh } from "@/components/app/client-bits";
import { Empty, External, Notice, Panel, Section, Status } from "@/components/app/page";
import { isDecisionRole, linkedinCompanySearch, linkedinPeopleSearch } from "@/domain/contacts";
import {
  CHANNEL_LABELS, CONTACT_ORIGIN_LABELS, DRAFT_STATUS_LABELS, EMAIL_CHECK_LABELS, EMAIL_ORIGIN_LABELS, EMAIL_STATUS_LABELS, FIELD_LABELS, LAWFUL_BASIS_LABELS, RUN_STATUS_LABELS,
} from "@/domain/labels";
import { CALLING_RULE, CHANNELS, mailtoHref, obstacles, OUTCOMES, type Channel } from "@/domain/outreach";
import { count, formatDate, formatDateTime, formatUsd, personName } from "@/lib/format";
import type { getSalesView } from "@/server/services/outreach";
import { ContactDialog, DraftDialog, EditDraft, RecordOutreach, RemoveContact, TaskDialog } from "./sales-forms";

type View = Awaited<ReturnType<typeof getSalesView>>;
type Contact = View["contacts"][number];
type Evidence = { id: string; field: string; value: string };

const contactName = (c: { full_name: string | null; job_title: string | null; email?: string | null }) => c.full_name ?? (c.job_title ? `Unnamed ${c.job_title}` : c.email ?? "Unnamed contact");

/** The channels this person may be approached on now. The server checks again. */
function reachable(c: Contact): Channel[] {
  const recipient = { email: c.email, emailStatus: c.email_status, phone: c.phone, linkedinUrl: c.linkedin_url, lawfulBasis: c.lawful_basis };
  const blocked = (ch: Channel) => (ch === "email" ? c.email_suppressed : ch === "phone" || ch === "whatsapp" ? c.phone_suppressed : c.email_suppressed ?? c.phone_suppressed);
  return CHANNELS.filter((ch) => !blocked(ch) && !obstacles(ch, recipient).length);
}

const digits = (phone: string) => phone.replace(/[^\d]/g, "");

function EmailLine({ c }: { c: Contact }) {
  if (!c.email) return null;
  return (
    <p className="break-all">
      {c.email} <Status value={c.email_status === "invalid" ? "failed" : c.email_status} label={EMAIL_STATUS_LABELS[c.email_status]} />
      <span className="block text-muted-foreground">
        {c.email_origin ? EMAIL_ORIGIN_LABELS[c.email_origin as keyof typeof EMAIL_ORIGIN_LABELS] : null}
        {c.email_check && c.email_checked_at ? `. Checked ${formatDate(c.email_checked_at)}: ${EMAIL_CHECK_LABELS[c.email_check as keyof typeof EMAIL_CHECK_LABELS].toLowerCase()}` : ""}
      </span>
    </p>
  );
}

export function ContactsSection({ companyId, companyName, view, editable, claims, searchProblems, checkProblem, titles, hasDomain, callingNow }: {
  companyId: string; companyName: string; view: View; editable: boolean; claims: boolean; searchProblems: string[]; checkProblem: string | null; titles: string[]; hasDomain: boolean; callingNow: boolean;
}) {
  const { contacts, search } = view;
  const searching = search?.status === "queued" || search?.status === "running";
  const checking = contacts.some((c) => c.checking);
  return (
    <Section title="Contacts" action={editable ? <ContactDialog companyId={companyId} claims={claims} /> : null}>
      <AutoRefresh active={searching || checking} />
      {contacts.length ? (
        <Panel><ul className="divide-y">{contacts.map((c) => {
          const stop = c.email_suppressed ?? c.phone_suppressed;
          return (
            <li key={c.id} className="grid gap-1 px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium"><bdi>{contactName(c)}</bdi>{isDecisionRole(c.job_title) ? <span className="ms-2 font-normal text-muted-foreground">Decision-maker</span> : null}</p>
                  {c.full_name && c.job_title ? <p dir="auto">{c.job_title}{c.role_state === "confirmed" ? <span className="text-muted-foreground"> · role confirmed</span> : null}</p> : null}
                </div>
                {editable ? (
                  <div className="flex gap-1">
                    <ContactDialog companyId={companyId} contact={{
                      id: c.id, fullName: c.full_name ?? "", jobTitle: c.job_title ?? "", email: c.email ?? "", phone: c.phone ?? "", linkedinUrl: c.linkedin_url ?? "", roleConfirmed: c.role_state === "confirmed",
                      lawfulBasis: c.lawful_basis, lawfulBasisNote: c.lawful_basis_note ?? "", notes: c.notes ?? "",
                    }} />
                    <RemoveContact companyId={companyId} contactId={c.id} name={contactName(c)} />
                  </div>
                ) : null}
              </div>
              {stop ? <p className="text-destructive">Do not contact{c.email_suppressed && c.phone_suppressed ? "" : c.email_suppressed ? " by email" : " by phone"}: {stop}</p> : null}
              <EmailLine c={c} />
              {c.phone ? (
                <p>{callingNow && !c.phone_suppressed ? <a href={`tel:${c.phone}`} className="text-primary underline underline-offset-2">{c.phone}</a> : c.phone}
                  {!callingNow && !c.phone_suppressed ? <span className="text-muted-foreground"> · {CALLING_RULE}</span> : null}</p>
              ) : null}
              {c.linkedin_url ? <p><External href={c.linkedin_url}>LinkedIn profile</External></p> : null}
              <p className="text-muted-foreground">
                {c.lawful_basis === "not_assessed" ? <span className="text-warning">Lawful basis not recorded</span> : <>{LAWFUL_BASIS_LABELS[c.lawful_basis]}{c.lawful_basis_note ? `: ${c.lawful_basis_note}` : ""}{c.basis_by_email ? <>, recorded by <bdi>{personName(c.basis_by_name, c.basis_by_email)}</bdi>{c.lawful_basis_set_at ? ` on ${formatDate(c.lawful_basis_set_at)}` : ""}</> : null}</>}
              </p>
              <p className="text-muted-foreground">{CONTACT_ORIGIN_LABELS[c.origin]}{c.providers?.length ? ` (${c.providers.join(", ")})` : ""}, added {formatDate(c.created_at)}</p>
              {c.elsewhere ? <p className="text-warning">The same email address is also a contact at <bdi>{c.elsewhere}</bdi>.</p> : null}
              {c.notes ? <p className="whitespace-pre-wrap" dir="auto">{c.notes}</p> : null}
              {c.checking ? <p className="text-muted-foreground" role="status">Checking the email address…</p>
                : editable && c.email && c.email_status !== "verified" && !c.email_suppressed && !checkProblem ? (
                  <ActionButton variant="outline" size="sm" className="justify-self-start" action={checkEmailAction.bind(null, companyId, c.id)} success="Checking the address">Check email</ActionButton>
                ) : null}
            </li>
          );
        })}</ul></Panel>
      ) : <Empty title="No contacts yet">{editable ? "Add someone you know, or search for people at this company." : null}</Empty>}

      <Panel className="mt-3 grid gap-2 p-4">
        {search ? (
          <div>
            <p className="flex flex-wrap justify-between gap-x-3"><span>Contact search: <Status value={search.status} label={RUN_STATUS_LABELS[search.status]} /></span><span className="text-muted-foreground">{formatDate(search.created_at)}</span></p>
            {searching ? <p className="text-muted-foreground" role="status">{search.status === "queued" ? "Waiting for the worker" : `Step ${search.progress_done ?? 0} of ${search.progress_total ?? 0}`}</p> : null}
            {search.finished_at ? <p className="text-muted-foreground">{count(search.added, "new contact")}{search.found > search.added ? `, ${search.found - search.added} already known` : ""}. Cost about {formatUsd(search.cost ?? 0)}.</p> : null}
            {search.error_message ? <p className={search.status === "failed" ? "text-destructive" : "text-muted-foreground"}>{search.error_message}</p> : null}
          </div>
        ) : null}
        {searchProblems.length ? <p className="text-muted-foreground">Contact search is not configured. {searchProblems.join(" ")}</p>
          : editable && !searching ? (hasDomain ? (
            <ActionButton variant="outline" className="justify-self-start" action={findContactsAction.bind(null, companyId)} success="Searching for contacts"
              confirm={{ title: "Search for contacts?", body: <>Apollo and Hunter are asked for people at this company. Each person revealed uses provider credits. Found addresses stay unverified until checked.{claims ? " This makes the company yours." : ""}</>, button: "Search" }}>
              {search ? "Search again" : "Find contacts"}
            </ActionButton>
          ) : <p className="text-muted-foreground">Add the company&apos;s own website to search for contacts.</p>) : null}
        <div>
          <p className="font-medium">Search LinkedIn yourself</p>
          <p className="text-muted-foreground">Opens LinkedIn in a new tab. Add anyone relevant here by hand.</p>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            <li><External href={linkedinCompanySearch(companyName)}>The company</External></li>
            {titles.slice(0, 5).map((t) => <li key={t}><External href={linkedinPeopleSearch(`${t} ${companyName}`)}>{t}</External></li>)}
          </ul>
        </div>
      </Panel>
    </Section>
  );
}

export function OutreachSection({ companyId, view, evidence, editable, claims, claudeProblem, callingNow }: {
  companyId: string; view: View; evidence: Evidence[]; editable: boolean; claims: boolean; claudeProblem: string | null; callingNow: boolean;
}) {
  const { contacts, drafts, history } = view;
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const facts = new Map(evidence.map((e) => [e.id, e]));
  const options = contacts.map((c) => ({ id: c.id, name: contactName(c), channels: reachable(c) }));
  const writing = drafts.some((d) => d.writing);
  return (
    <Section title="Outreach" action={editable ? <div className="flex gap-2"><RecordOutreach companyId={companyId} contacts={options} callingNow={callingNow} /><DraftDialog companyId={companyId} contacts={options} claude={claudeProblem} claims={claims} /></div> : null}>
      <AutoRefresh active={writing} />
      {drafts.length ? (
        <Panel className="mb-3"><ul className="divide-y">{drafts.map((d) => {
          const to = d.contact_id ? byId.get(d.contact_id) : null;
          const used = d.evidence.flatMap((e) => facts.get(e) ?? []);
          return (
            <li key={d.id} className="grid gap-2 px-4 py-3">
              <p className="flex flex-wrap justify-between gap-x-3">
                <span><span className="font-medium">{CHANNEL_LABELS[d.channel]}</span> to <bdi>{to ? contactName(to) : "the company"}</bdi></span>
                <span>{d.writing ? <Status value="running" label="Claude is writing" /> : <Status value={d.sent_at ? "done" : d.status === "approved" ? "accepted" : d.status} label={d.sent_at ? `Sent ${formatDate(d.sent_at)}` : DRAFT_STATUS_LABELS[d.status]} />}</span>
              </p>
              <p className="text-muted-foreground" dir="auto">{d.purpose}</p>
              {d.error_message ? <p className="text-destructive">{d.error_message}</p> : null}
              {d.body ? (
                <div className="rounded-xl border bg-white/70 p-3">
                  {d.subject ? <p className="mb-2 font-medium" dir="auto">{d.subject}</p> : null}
                  <p className="whitespace-pre-wrap" dir="auto">{d.body}</p>
                </div>
              ) : null}
              {used.length ? (
                <details><summary className="cursor-pointer text-muted-foreground">Based on {count(used.length, "piece of evidence", "pieces of evidence")}</summary>
                  <ul className="mt-1 list-disc ps-5">{used.map((e) => <li key={e.id} dir="auto">{FIELD_LABELS[e.field] ?? e.field}: {e.value}</li>)}</ul>
                </details>
              ) : null}
              <p className="text-muted-foreground">
                {d.model ? "Drafted by Claude" : "Written"}{d.author_email ? <> for <bdi>{personName(d.author_name, d.author_email)}</bdi></> : null}, {formatDateTime(d.created_at)}
                {d.status === "approved" && d.reviewer_email ? <>. Approved by <bdi>{personName(d.reviewer_name, d.reviewer_email)}</bdi>{d.reviewed_at ? `, ${formatDateTime(d.reviewed_at)}` : ""}</> : null}
              </p>
              {editable && !d.writing && d.status !== "rejected" ? (
                <div className="flex flex-wrap gap-2">
                  {d.status === "draft" && d.body ? (
                    <ActionButton size="sm" action={approveDraftAction.bind(null, d.id)} success="Approved. Send it from your own account, then record it."
                      confirm={{ title: "Approve this message?", body: "You have read it, every statement in it is true, and it may go to this person. Nothing is sent by the app.", button: "Approve" }}>Approve</ActionButton>
                  ) : null}
                  {d.status === "approved" && !d.sent_at && to ? <SendLinks channel={d.channel} contact={to} subject={d.subject} body={d.body} callingNow={callingNow} /> : null}
                  {d.status === "approved" && !d.sent_at ? <RecordOutreach companyId={companyId} contacts={options} draft={{ id: d.id, contactId: d.contact_id, channel: d.channel }} label="Record as sent" callingNow={callingNow} /> : null}
                  {!d.sent_at ? <EditDraft draftId={d.id} channel={d.channel} subject={d.subject ?? ""} body={d.body} /> : null}
                  {!d.sent_at ? <ActionButton variant="ghost" size="sm" action={discardDraftAction.bind(null, d.id)} success="Draft discarded">Discard</ActionButton> : null}
                </div>
              ) : null}
            </li>
          );
        })}</ul></Panel>
      ) : null}
      {history.length ? (
        <Panel><ol className="divide-y">{history.map((h) => (
          <li key={h.id} className="px-4 py-2.5">
            <p><span className="font-medium">{CHANNEL_LABELS[h.channel]}</span>{h.full_name || h.job_title ? <> with <bdi>{contactName({ full_name: h.full_name, job_title: h.job_title })}</bdi></> : null}: {OUTCOMES[h.outcome as keyof typeof OUTCOMES] ?? h.outcome}</p>
            {h.notes ? <p className="whitespace-pre-wrap" dir="auto">{h.notes}</p> : null}
            <p className="text-muted-foreground"><bdi>{personName(h.performer_name, h.performer_email)}</bdi> · {formatDateTime(h.performed_at)}</p>
          </li>
        ))}</ol></Panel>
      ) : !drafts.length ? <Empty title="No outreach yet">{editable ? "Draft a message, approve it, send it from your own account, then record it." : null}</Empty> : null}
    </Section>
  );
}

/** Opens the salesperson's own app. The app never sends. */
function SendLinks({ channel, contact, subject, body, callingNow }: { channel: Channel; contact: Contact; subject: string | null; body: string; callingNow: boolean }) {
  const link = "inline-flex h-8 items-center rounded-[10px] border border-white bg-white/75 px-3 text-[0.8rem] font-medium shadow-xs ring-1 ring-black/5 hover:bg-white max-md:h-9";
  if (channel === "email" && contact.email) return <a className={link} href={mailtoHref(contact.email, subject, body)}>Open in my email</a>;
  if (channel === "phone" && contact.phone) return callingNow ? <a className={link} href={`tel:${contact.phone}`}>Call {contact.phone}</a> : <span className="text-muted-foreground">{CALLING_RULE}</span>;
  if (channel === "whatsapp" && contact.phone) return <a className={link} href={`https://wa.me/${digits(contact.phone)}?text=${encodeURIComponent(body)}`} target="_blank" rel="noopener noreferrer">Open in WhatsApp</a>;
  if (channel === "linkedin" && contact.linkedin_url) return <a className={link} href={contact.linkedin_url} target="_blank" rel="noopener noreferrer">Open their profile</a>;
  return null;
}

export function TasksSection({ companyId, view, editable, members, me }: { companyId: string; view: View; editable: boolean; members: { id: string; name: string }[]; me: string }) {
  const { tasks, contacts } = view;
  return (
    <Section title="Tasks" action={editable ? <TaskDialog companyId={companyId} contacts={contacts.map((c) => ({ id: c.id, name: contactName(c) }))} members={members} me={me} /> : null}>
      {tasks.length ? (
        <Panel><ul className="divide-y">{tasks.map((t) => {
          // eslint-disable-next-line react-hooks/purity -- A server component renders once for each request.
          const late = t.status === "open" && t.due_at && t.due_at.getTime() < Date.now() - 86_400_000;
          const mine = t.assigned_to === me;
          return (
            <li key={t.id} className="grid gap-1 px-4 py-2.5">
              <p className={t.status === "open" ? "font-medium" : "text-muted-foreground line-through"} dir="auto">{t.title}</p>
              <p className="text-muted-foreground">
                {t.due_at ? <span className={late ? "text-destructive" : undefined}>Due {formatDate(t.due_at)}</span> : "No date"}
                {t.assignee_email && !mine ? <> · <bdi>{personName(t.assignee_name, t.assignee_email)}</bdi></> : null}
                {t.contact_name ? <> · <bdi>{t.contact_name}</bdi></> : null}
              </p>
              {t.notes ? <p className="whitespace-pre-wrap" dir="auto">{t.notes}</p> : null}
              {(mine || editable) ? (
                <div className="flex gap-2">
                  {t.status === "open" ? <>
                    <ActionButton size="sm" variant="outline" action={setTaskStatusAction.bind(null, t.id, "done")} success="Task done">Done</ActionButton>
                    <ActionButton size="sm" variant="ghost" action={setTaskStatusAction.bind(null, t.id, "cancelled")} success="Task cancelled">Cancel task</ActionButton>
                  </> : <ActionButton size="sm" variant="ghost" action={setTaskStatusAction.bind(null, t.id, "open")} success="Task reopened">Reopen</ActionButton>}
                </div>
              ) : null}
            </li>
          );
        })}</ul></Panel>
      ) : <Empty title="No tasks" />}
    </Section>
  );
}

/** Says who is working a company, so that two people do not approach it unknowingly. */
export function WorkingNotice({ owner, mine, manager, contacted }: { owner: string | null; mine: boolean; manager: boolean; contacted: Date | null }) {
  if (!owner) return <Notice tone="neutral" title="Nobody is working this company">Adding a contact, a draft or a task makes it yours, so colleagues can see you are on it.</Notice>;
  if (mine) return null;
  return (
    <Notice title={`${owner} is working this company`}>
      {contacted ? `Last contact ${formatDate(contacted)}. ` : ""}{manager ? "As a manager you can still act here. Coordinate with them first." : "You can read it, but only they can contact people here. Ask a manager to reassign it."}
    </Notice>
  );
}
