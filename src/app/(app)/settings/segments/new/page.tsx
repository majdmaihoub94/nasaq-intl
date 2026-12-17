import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page";
import { INITIAL_COVERAGE } from "@/domain/geography";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { SegmentForm } from "../segment-form";

export const metadata: Metadata = { title: "New segment" };

export default async function NewSegmentPage() {
  if (!can(await requireActor(), "segments.manage")) redirect("/settings/segments");
  return (
    <>
      <PageHeader title="New segment" back={{ href: "/settings/segments", label: "Segments" }} />
      <SegmentForm id={null} readOnly={false} values={{
        name: "", description: "", priorityWeight: 50, isActive: true, emirates: INITIAL_COVERAGE, relevantServices: [], targetJobTitles: [], qualificationCriteria: [],
        partnershipOpportunities: "", outreachApproach: "", keywordsEn: [], keywordsAr: [], excludedEn: [], excludedAr: [],
      }} />
    </>
  );
}
