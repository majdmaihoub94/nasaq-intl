import { Empty, PageHeader, Panel } from "@/components/app/page";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getOrganisation } from "@/server/services/campaigns";
import { OrganisationForm } from "./organisation-form";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Organisation");

export default async function OrganisationPage() {
  const actor = await requireActor();
  const t = await getT();
  if (!can(actor, "organisation.manage")) return <Empty title={t("Admins manage these settings")} />;
  const org = await getOrganisation(actor);
  return (
    <>
      <PageHeader title={t("Organisation")} />
      <Panel className="max-w-2xl p-4"><OrganisationForm name={org.name} retention={org.snippet_retention_days} domains={org.excluded_domains.join("\n")} /></Panel>
    </>
  );
}
