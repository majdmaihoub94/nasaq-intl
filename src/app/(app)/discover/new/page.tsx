import { PageHeader } from "@/components/app/page";
import { INITIAL_COVERAGE } from "@/domain/geography";
import { requireActor } from "@/server/auth/session";
import { CampaignForm } from "../campaign-form";
import { campaignFormOptions } from "../form-options";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("New campaign");

export default async function NewCampaignPage() {
  const actor = await requireActor();
  const t = await getT();
  const options = await campaignFormOptions(actor);
  return (
    <>
      <PageHeader title={t("New campaign")} back={{ href: "/discover", label: t("Discover") }} description={t("Nothing is searched until you run the campaign. You will see the cost first.")} />
      <CampaignForm id={null} {...options} values={{
        name: "", segmentId: "", emirates: INITIAL_COVERAGE.slice(0, 1), city: "", district: "", languages: ["en", "ar"], extraKeywords: "", excludedKeywords: "",
        maxResults: 50, maxQueries: 10, researchDepth: "basic", dailyCreditBudget: 25, frequency: "manual", assignedTo: actor.role === "salesperson" ? actor.userId : "",
      }} />
    </>
  );
}
