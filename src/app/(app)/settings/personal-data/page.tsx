import Link from "next/link";
import { Empty, External, PageHeader, Panel, Section } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CHANNEL_LABELS, EMAIL_STATUS_LABELS, FIELD_LABELS, LAWFUL_BASIS_LABELS } from "@/domain/labels";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { findPersonalData, personQuery } from "@/server/services/contacts";
import { EraseForm } from "./erase-form";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Personal data");

export default async function PersonalDataPage({ searchParams }: PageProps<"/settings/personal-data">) {
  const actor = await requireActor();
  const t = await getT();
  if (!can(actor, "personal_data.manage")) return <Empty title={t("Only admins handle personal data requests")} />;
  const raw = (await searchParams).q;
  const parsed = personQuery.safeParse(Array.isArray(raw) ? raw[0] : raw ?? "");
  const query = parsed.success ? parsed.data : null;
  const found = query ? await findPersonalData(actor, query) : null;
  const lower = (text: string) => (t.locale === "en" ? text.toLowerCase() : text);
  return (
    <>
      <PageHeader title={t("Personal data")} description={t("Answer a request to see or delete what is stored about a person. Search by email, phone number or name.")} />
      <form className="mb-5 flex max-w-xl gap-2" role="search">
        <Input type="search" name="q" dir="auto" defaultValue={query ?? ""} placeholder={t("name@example.ae, +971…, or a name")} aria-label={t("Person to look for")} />
        <Button type="submit">{t("Search")}</Button>
      </form>
      {raw && !parsed.success ? <p className="mb-4 text-destructive">{t.message(parsed.error.issues[0]?.message ?? "")}</p> : null}
      {!found ? <Empty title={t("Search for a person")}>{t("Everything stored about them is listed here: contact records, where each came from, outreach, website evidence that names them, and do-not-contact entries.")}</Empty> : (
        <div className="grid gap-6">
          <Section title={t("Contacts ({n})", { n: found.contacts.length })}>
            {found.contacts.length ? <EraseForm people={found.contacts.map((c) => ({
              id: c.id, name: c.full_name ?? c.email ?? c.phone ?? t("Unnamed contact"), company: c.company_name, companyId: c.company_id,
              lines: [
                c.job_title, c.email ? `${c.email} (${lower(t(EMAIL_STATUS_LABELS[c.email_status]))})` : null, c.phone, c.linkedin_url,
                `${t("Lawful basis:")} ${lower(t(LAWFUL_BASIS_LABELS[c.lawful_basis]))}${c.lawful_basis_note ? `${t.locale === "ar" ? "، " : ", "}${c.lawful_basis_note}` : ""}`,
                `${t("Sources:")} ${c.sources?.map((source) => t.message(source)).join(t.locale === "ar" ? "؛ " : "; ") ?? t("none recorded")}`,
                t("{outreach} outreach records, {drafts} drafts. Added {date}", { outreach: c.outreach, drafts: c.drafts, date: t.date(c.created_at) }), c.notes ? `${t("Notes:")} ${c.notes}` : null,
              ].filter((l): l is string => Boolean(l)),
            }))} /> : <Empty title={t("No contact records")} />}
          </Section>
          <Section title={t("Website evidence ({n})", { n: found.evidence.length })}>
            {found.evidence.length ? (
              <Panel><ul className="divide-y">{found.evidence.map((e) => (
                <li key={e.id} className="px-4 py-2.5">
                  <p>{t(FIELD_LABELS[e.field] ?? e.field)}: <bdi>{e.value}</bdi></p>
                  <p className="text-muted-foreground"><Link href={`/companies/${e.company_id}#evidence`} className="hover:underline"><bdi>{e.company_name}</bdi></Link>{e.source_url ? <> · <External href={e.source_url}>{t("source")}</External></> : null}</p>
                </li>
              ))}</ul></Panel>
            ) : <Empty title={t("No evidence names them")} />}
            <p className="mt-2 text-muted-foreground">{t("Evidence quotes what a company published about its own staff. Remove an item by marking it disputed on the company page.")}</p>
          </Section>
          <Section title={t("Do not contact ({n})", { n: found.suppressed.length })}>
            {found.suppressed.length ? (
              <Panel><ul className="divide-y">{found.suppressed.map((s) => (
                <li key={s.id} className="px-4 py-2.5"><p className="break-all"><bdi dir="ltr">{s.value}</bdi> · {s.channel ? t(CHANNEL_LABELS[s.channel]) : t("every channel")}</p><p className="text-muted-foreground"><span dir="auto">{t.message(s.reason)}</span>{t.locale === "ar" ? "، " : ", "}{t.date(s.created_at)}</p></li>
              ))}</ul></Panel>
            ) : <Empty title={t("Not on the list")} />}
          </Section>
        </div>
      )}
    </>
  );
}
