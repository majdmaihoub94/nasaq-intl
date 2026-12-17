import type { Metadata } from "next";
import Link from "next/link";
import { Empty, External, PageHeader, Panel, Section } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CHANNEL_LABELS, EMAIL_STATUS_LABELS, FIELD_LABELS, LAWFUL_BASIS_LABELS } from "@/domain/labels";
import { formatDate } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { findPersonalData, personQuery } from "@/server/services/contacts";
import { EraseForm } from "./erase-form";

export const metadata: Metadata = { title: "Personal data" };

export default async function PersonalDataPage({ searchParams }: PageProps<"/settings/personal-data">) {
  const actor = await requireActor();
  if (!can(actor, "personal_data.manage")) return <Empty title="Only admins handle personal data requests" />;
  const raw = (await searchParams).q;
  const parsed = personQuery.safeParse(Array.isArray(raw) ? raw[0] : raw ?? "");
  const query = parsed.success ? parsed.data : null;
  const found = query ? await findPersonalData(actor, query) : null;
  return (
    <>
      <PageHeader title="Personal data" description="Answer a request to see or delete what is stored about a person. Search by email, phone number or name." />
      <form className="mb-5 flex max-w-xl gap-2" role="search">
        <Input type="search" name="q" defaultValue={query ?? ""} placeholder="name@example.ae, +971…, or a name" aria-label="Person to look for" />
        <Button type="submit">Search</Button>
      </form>
      {raw && !parsed.success ? <p className="mb-4 text-destructive">{parsed.error.issues[0]?.message}</p> : null}
      {!found ? <Empty title="Search for a person">Everything stored about them is listed here: contact records, where each came from, outreach, website evidence that names them, and do-not-contact entries.</Empty> : (
        <div className="grid gap-6">
          <Section title={`Contacts (${found.contacts.length})`}>
            {found.contacts.length ? <EraseForm people={found.contacts.map((c) => ({
              id: c.id, name: c.full_name ?? c.email ?? c.phone ?? "Unnamed contact", company: c.company_name, companyId: c.company_id,
              lines: [
                c.job_title, c.email ? `${c.email} (${EMAIL_STATUS_LABELS[c.email_status].toLowerCase()})` : null, c.phone, c.linkedin_url,
                `Lawful basis: ${LAWFUL_BASIS_LABELS[c.lawful_basis].toLowerCase()}${c.lawful_basis_note ? `, ${c.lawful_basis_note}` : ""}`,
                `Sources: ${c.sources?.join("; ") ?? "none recorded"}`, `${c.outreach} outreach records, ${c.drafts} drafts. Added ${formatDate(c.created_at)}`, c.notes ? `Notes: ${c.notes}` : null,
              ].filter((l): l is string => Boolean(l)),
            }))} /> : <Empty title="No contact records" />}
          </Section>
          <Section title={`Website evidence (${found.evidence.length})`}>
            {found.evidence.length ? (
              <Panel><ul className="divide-y">{found.evidence.map((e) => (
                <li key={e.id} className="px-4 py-2.5">
                  <p dir="auto">{FIELD_LABELS[e.field] ?? e.field}: {e.value}</p>
                  <p className="text-muted-foreground"><Link href={`/companies/${e.company_id}#evidence`} className="hover:underline"><bdi>{e.company_name}</bdi></Link>{e.source_url ? <> · <External href={e.source_url}>source</External></> : null}</p>
                </li>
              ))}</ul></Panel>
            ) : <Empty title="No evidence names them" />}
            <p className="mt-2 text-muted-foreground">Evidence quotes what a company published about its own staff. Remove an item by marking it disputed on the company page.</p>
          </Section>
          <Section title={`Do not contact (${found.suppressed.length})`}>
            {found.suppressed.length ? (
              <Panel><ul className="divide-y">{found.suppressed.map((s) => (
                <li key={s.id} className="px-4 py-2.5"><p className="break-all">{s.value} · {s.channel ? CHANNEL_LABELS[s.channel] : "every channel"}</p><p className="text-muted-foreground" dir="auto">{s.reason}, {formatDate(s.created_at)}</p></li>
              ))}</ul></Panel>
            ) : <Empty title="Not on the list" />}
          </Section>
        </div>
      )}
    </>
  );
}
