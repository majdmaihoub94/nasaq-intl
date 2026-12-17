import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/app/page";
import { requireActor } from "@/server/auth/session";
import { canEditCampaign, getCampaign } from "@/server/services/campaigns";
import { CampaignForm } from "../../campaign-form";
import { campaignFormOptions } from "../../form-options";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Edit campaign");

export default async function EditCampaignPage({ params }: PageProps<"/discover/[id]/edit">) {
  const actor = await requireActor();
  const t = await getT();
  const { id } = await params;
  const campaign = z.uuid().safeParse(id).success ? await getCampaign(actor, id) : null;
  if (!campaign) notFound();
  if (!canEditCampaign(actor, campaign)) redirect(`/discover/${id}`);
  const options = await campaignFormOptions(actor, { segmentId: campaign.segment_id, assignedTo: campaign.assigned_to });
  return (
    <>
      <PageHeader title={t("Edit campaign")} back={{ href: `/discover/${id}`, label: campaign.name }} description={t("Changes apply from the next run.")} />
      <CampaignForm id={id} {...options} values={{
        name: campaign.name, segmentId: campaign.segment_id, emirates: campaign.emirates, city: campaign.city ?? "", district: campaign.district ?? "", languages: campaign.languages,
        extraKeywords: campaign.extra_keywords.join("\n"), excludedKeywords: campaign.excluded_keywords.join("\n"), maxResults: campaign.max_results, maxQueries: campaign.max_queries,
        researchDepth: campaign.research_depth, dailyCreditBudget: campaign.daily_credit_budget, frequency: campaign.frequency, assignedTo: campaign.assigned_to ?? "",
      }} />
    </>
  );
}
