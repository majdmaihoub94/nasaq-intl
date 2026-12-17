import type { Metadata } from "next";
import Link from "next/link";
import { dismissDuplicateAction, mergeCompaniesAction } from "@/app/actions/companies";
import { ActionButton } from "@/components/app/action-button";
import { Empty, PageHeader, Panel } from "@/components/app/page";
import { formatDate } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { listDuplicates } from "@/server/services/companies";

export const metadata: Metadata = { title: "Possible duplicates" };

export default async function DuplicatesPage() {
  const actor = await requireActor();
  const back = { href: "/companies", label: "Companies" };
  if (!can(actor, "duplicates.resolve")) {
    return <><PageHeader title="Possible duplicates" back={back} /><Empty title="Managers review duplicates">Ask a manager if two companies should be merged.</Empty></>;
  }
  const pairs = await listDuplicates(actor);
  return (
    <>
      <PageHeader title="Possible duplicates" back={back} description="These look alike but are not certain matches. Nothing is merged until you decide." />
      {pairs.length ? (
        <ul className="grid gap-3">{pairs.map((p) => {
          const sides = [
            { id: p.a_id, name: p.a_name, domain: p.a_domain, phone: p.a_phone, email: p.a_email, created: p.a_created },
            { id: p.b_id, name: p.b_name, domain: p.b_domain, phone: p.b_phone, email: p.b_email, created: p.b_created },
          ];
          return (
            <li key={p.id}>
              <Panel className="p-4">
                <p className="mb-3 text-muted-foreground">{p.reasons.join(". ")}</p>
                <div className="grid gap-4 sm:grid-cols-2">{sides.map((s, i) => {
                  const other = sides[1 - i]!;
                  return (
                    <div key={s.id} className="flex flex-col items-start gap-0.5">
                      <Link href={`/companies/${s.id}`} className="font-medium hover:underline"><bdi>{s.name}</bdi></Link>
                      <span>{s.domain ?? <span className="text-muted-foreground">No website</span>}</span>
                      <span>{s.phone ?? <span className="text-muted-foreground">No phone</span>}</span>
                      {s.email ? <span>{s.email}</span> : null}
                      <span className="text-muted-foreground">Added {formatDate(s.created)}</span>
                      <ActionButton size="sm" variant="outline" className="mt-2" action={mergeCompaniesAction.bind(null, p.id, s.id)} success="Companies merged"
                        confirm={{ title: "Merge these companies?", body: <><bdi>{s.name}</bdi> is kept. It takes the sources, evidence and activity of <bdi>{other.name}</bdi>, and any details it is missing. This cannot be undone.</>, button: "Merge" }}>
                        Merge, keep this one
                      </ActionButton>
                    </div>
                  );
                })}</div>
                <div className="mt-4 border-t pt-3"><ActionButton size="sm" variant="ghost" action={dismissDuplicateAction.bind(null, p.id)} success="Marked as different companies">They are different companies</ActionButton></div>
              </Panel>
            </li>
          );
        })}</ul>
      ) : <Empty title="No possible duplicates" action={{ href: "/companies", label: "Back to companies" }} />}
    </>
  );
}
