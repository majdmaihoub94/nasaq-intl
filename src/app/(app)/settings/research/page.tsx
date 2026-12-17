import type { Metadata } from "next";
import { Empty, PageHeader, Panel } from "@/components/app/page";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getOrganisation } from "@/server/services/campaigns";
import { ResearchSettingsForm } from "./research-form";

export const metadata: Metadata = { title: "Research settings" };

export default async function ResearchSettingsPage() {
  const actor = await requireActor();
  if (!can(actor, "organisation.manage")) return <Empty title="Admins manage these settings" />;
  const org = await getOrganisation(actor);
  return (
    <>
      <PageHeader title="Research" description="Limits for reading company websites. Budgets are set under Providers and budgets." />
      <Panel className="max-w-2xl p-4">
        <ResearchSettingsForm values={{ maxPages: org.research_max_pages, maxAttempts: org.research_max_attempts, auto: org.research_auto, minRelevance: org.research_auto_min_relevance }} />
      </Panel>
    </>
  );
}
