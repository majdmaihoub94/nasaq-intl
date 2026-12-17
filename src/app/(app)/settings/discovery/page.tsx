import type { Metadata } from "next";
import { Empty, PageHeader, Panel } from "@/components/app/page";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getOrganisation } from "@/server/services/campaigns";
import { OrganisationForm } from "./organisation-form";

export const metadata: Metadata = { title: "Organisation" };

export default async function OrganisationPage() {
  const actor = await requireActor();
  if (!can(actor, "organisation.manage")) return <Empty title="Admins manage these settings" />;
  const org = await getOrganisation(actor);
  return (
    <>
      <PageHeader title="Organisation" />
      <Panel className="max-w-2xl p-4"><OrganisationForm name={org.name} retention={org.snippet_retention_days} domains={org.excluded_domains.join("\n")} /></Panel>
    </>
  );
}
