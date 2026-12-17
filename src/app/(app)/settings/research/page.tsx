import type { Metadata } from "next";
import { Empty, PageHeader, Panel, Section } from "@/components/app/page";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getOrganisation } from "@/server/services/campaigns";
import { ContactSettingsForm, ResearchSettingsForm } from "./research-form";

export const metadata: Metadata = { title: "Research settings" };

export default async function ResearchSettingsPage() {
  const actor = await requireActor();
  if (!can(actor, "organisation.manage")) return <Empty title="Admins manage these settings" />;
  const org = await getOrganisation(actor);
  return (
    <>
      <PageHeader title="Research" description="Limits for reading company websites and finding contacts. Budgets are set under Providers and budgets." />
      <div className="grid max-w-2xl gap-6">
        <Section title="Websites">
          <Panel className="p-4">
            <ResearchSettingsForm values={{ maxPages: org.research_max_pages, maxAttempts: org.research_max_attempts, auto: org.research_auto, minRelevance: org.research_auto_min_relevance }} />
          </Panel>
        </Section>
        <Section title="Contacts">
          <Panel className="p-4"><ContactSettingsForm maxReveals={org.contact_max_reveals} /></Panel>
        </Section>
      </div>
    </>
  );
}
