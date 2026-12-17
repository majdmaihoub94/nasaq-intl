import Link from "next/link";
import { dismissDuplicateAction, mergeCompaniesAction } from "@/app/actions/companies";
import { ActionButton } from "@/components/app/action-button";
import { Empty, PageHeader, Panel } from "@/components/app/page";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listDuplicates } from "@/server/services/companies";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Possible duplicates");

export default async function DuplicatesPage() {
  const actor = await requireActor();
  const t = await getT();
  const back = { href: "/companies", label: t("Companies") };
  if (!can(actor, "duplicates.resolve")) {
    return <><PageHeader title={t("Possible duplicates")} back={back} /><Empty title={t("Managers review duplicates")}>{t("Ask a manager if two companies should be merged.")}</Empty></>;
  }
  const pairs = await listDuplicates(actor);
  return (
    <>
      <PageHeader title={t("Possible duplicates")} back={back} description={t("These look alike but are not certain matches. Nothing is merged until you decide.")} />
      {pairs.length ? (
        <ul className="grid gap-3">{pairs.map((p) => {
          const sides = [
            { id: p.a_id, name: p.a_name, domain: p.a_domain, phone: p.a_phone, email: p.a_email, created: p.a_created },
            { id: p.b_id, name: p.b_name, domain: p.b_domain, phone: p.b_phone, email: p.b_email, created: p.b_created },
          ];
          return (
            <li key={p.id}>
              <Panel className="p-4">
                <p className="mb-3 text-muted-foreground">{p.reasons.map((r) => t.message(r)).join(t.locale === "ar" ? ". " : ". ")}</p>
                <div className="grid gap-4 sm:grid-cols-2">{sides.map((s, i) => {
                  const other = sides[1 - i]!;
                  return (
                    <div key={s.id} className="flex flex-col items-start gap-0.5">
                      <Link href={`/companies/${s.id}`} className="font-medium hover:underline"><bdi>{s.name}</bdi></Link>
                      <span>{s.domain ?? <span className="text-muted-foreground">{t("No website")}</span>}</span>
                      <span dir="ltr">{s.phone ?? <span className="text-muted-foreground">{t("No phone")}</span>}</span>
                      {s.email ? <span>{s.email}</span> : null}
                      <span className="text-muted-foreground">{t("Added {date}", { date: t.date(s.created) })}</span>
                      <ActionButton size="sm" variant="outline" className="mt-2" action={mergeCompaniesAction.bind(null, p.id, s.id)} success={t("Companies merged")}
                        confirm={{ title: t("Merge these companies?"), body: t("{kept} is kept. It takes the sources, evidence and activity of {other}, and any details it is missing. This cannot be undone.", { kept: s.name, other: other.name }), button: t("Merge") }}>
                        {t("Merge, keep this one")}
                      </ActionButton>
                    </div>
                  );
                })}</div>
                <div className="mt-4 border-t pt-3"><ActionButton size="sm" variant="ghost" action={dismissDuplicateAction.bind(null, p.id)} success={t("Marked as different companies")}>{t("They are different companies")}</ActionButton></div>
              </Panel>
            </li>
          );
        })}</ul>
      ) : <Empty title={t("No possible duplicates")} action={{ href: "/companies", label: t("Back to companies") }} />}
    </>
  );
}
