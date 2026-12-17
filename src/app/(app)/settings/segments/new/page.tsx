import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page";
import { INITIAL_COVERAGE } from "@/domain/geography";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { SegmentForm } from "../segment-form";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("New segment");

export default async function NewSegmentPage() {
  if (!can(await requireActor(), "segments.manage")) redirect("/settings/segments");
  const t = await getT();
  return (
    <>
      <PageHeader title={t("New segment")} back={{ href: "/settings/segments", label: t("Segments") }} />
      <SegmentForm id={null} readOnly={false} values={{
        name: "", description: "", priorityWeight: 50, isActive: true, emirates: INITIAL_COVERAGE, relevantServices: [], targetJobTitles: [], qualificationCriteria: [],
        partnershipOpportunities: "", outreachApproach: "", keywordsEn: [], keywordsAr: [], excludedEn: [], excludedAr: [],
      }} />
    </>
  );
}
