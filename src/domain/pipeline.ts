/** The sales pipeline, in order. Pure. */

export const PIPELINE = [
  "discovered", "research_pending", "qualified", "contact_identified", "ready_for_outreach", "contacted", "responded", "meeting_scheduled",
  "requirements_collected", "proposal_requested", "proposal_submitted", "negotiation", "won", "lost", "nurture", "disqualified",
] as const;
export type Stage = (typeof PIPELINE)[number];

/** Stages a deal is being worked in, shown as the pipeline board. */
export const WORKING_STAGES = [
  "contact_identified", "ready_for_outreach", "contacted", "responded", "meeting_scheduled", "requirements_collected", "proposal_requested", "proposal_submitted", "negotiation",
] as const satisfies readonly Stage[];
export const CLOSED_STAGES = ["won", "lost", "nurture", "disqualified"] as const satisfies readonly Stage[];

export const needsReason = (stage: Stage) => stage === "lost" || stage === "disqualified";

const rank = (stage: Stage) => {
  const index = (WORKING_STAGES as readonly Stage[]).indexOf(stage);
  if (index >= 0) return index + 3;
  return ({ discovered: 0, research_pending: 1, qualified: 2 } as Partial<Record<Stage, number>>)[stage] ?? Number.POSITIVE_INFINITY;
};

/**
 * Moves a company on when work shows it has progressed, never back, and never
 * out of a closed stage, which only a person decides.
 */
export function advance(current: Stage, to: Stage): Stage | null {
  if ((CLOSED_STAGES as readonly Stage[]).includes(current)) return null;
  return rank(to) > rank(current) ? to : null;
}
