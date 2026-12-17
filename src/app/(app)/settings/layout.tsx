import { SubNav } from "@/components/app/nav";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  return (
    <>
      <SubNav label="Settings" items={[
        { href: "/settings/segments", label: "Segments" }, { href: "/settings/members", label: "Members" }, { href: "/settings/providers", label: "Providers and budgets" },
        ...(can(actor, "organisation.manage") ? [{ href: "/settings/discovery", label: "Organisation" }, { href: "/settings/research", label: "Research" }] : []),
        { href: "/settings/scoring", label: "Scoring" }, { href: "/settings/do-not-contact", label: "Do not contact" },
        ...(can(actor, "personal_data.manage") ? [{ href: "/settings/personal-data", label: "Personal data" }] : []),
        { href: "/settings/system", label: "Jobs" }, ...(can(actor, "audit.read") ? [{ href: "/settings/audit", label: "Audit log" }] : []),
      ]} />
      {children}
    </>
  );
}
