import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/app/page";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getSegment } from "@/server/services/segments";
import { SegmentForm } from "../segment-form";
import { getT, pageTitle } from "@/app/locale";

export const generateMetadata = pageTitle("Segment");

export default async function SegmentPage({ params }: PageProps<"/settings/segments/[id]">) {
  const actor = await requireActor();
  const t = await getT();
  const { id } = await params;
  const data = z.uuid().safeParse(id).success ? await getSegment(actor, id) : null;
  if (!data) notFound();
  const { segment: s, ...keywords } = data;
  return (
    <>
      <PageHeader title={s.name} back={{ href: "/settings/segments", label: t("Segments") }} />
      <SegmentForm id={id} readOnly={!can(actor, "segments.manage")} values={{
        name: s.name, description: s.description, priorityWeight: s.priority_weight, isActive: s.is_active, emirates: s.emirates, relevantServices: s.relevant_services,
        targetJobTitles: s.target_job_titles, qualificationCriteria: s.qualification_criteria, partnershipOpportunities: s.partnership_opportunities, outreachApproach: s.outreach_approach, ...keywords,
      }} />
    </>
  );
}
