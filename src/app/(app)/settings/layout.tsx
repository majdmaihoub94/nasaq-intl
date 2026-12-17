import { SubNav } from "@/components/app/nav";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getT } from "@/app/locale";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  const t = await getT();
  return (
    <>
      <SubNav label={t("Settings")} items={[
        { href: "/settings/segments", label: t("Segments") }, { href: "/settings/members", label: t("Members") }, { href: "/settings/providers", label: t("Providers and budgets") },
        ...(can(actor, "organisation.manage") ? [{ href: "/settings/discovery", label: t("Organisation") }, { href: "/settings/research", label: t("Research") }] : []),
        { href: "/settings/scoring", label: t("Scoring") }, { href: "/settings/do-not-contact", label: t("Do not contact") },
        ...(can(actor, "personal_data.manage") ? [{ href: "/settings/personal-data", label: t("Personal data") }] : []),
        { href: "/settings/system", label: t("Jobs") }, ...(can(actor, "audit.read") ? [{ href: "/settings/audit", label: t("Audit log") }] : []),
      ]} />
      {children}
    </>
  );
}
