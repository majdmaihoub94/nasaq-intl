export const STAGE_LABELS = {
  discovered: "Discovered", research_pending: "Shortlisted for research", qualified: "Qualified", contact_identified: "Contact identified",
  ready_for_outreach: "Ready for outreach", contacted: "Contacted", responded: "Responded", meeting_scheduled: "Meeting scheduled",
  requirements_collected: "Requirements collected", proposal_requested: "Proposal requested", proposal_submitted: "Proposal submitted",
  negotiation: "Negotiation", won: "Won", lost: "Lost", nurture: "Nurture", disqualified: "Disqualified",
} as const;

/** Stages a person can set before research and outreach exist. */
export const PHASE_1_STAGES = ["discovered", "research_pending", "disqualified"] as const;

export const ORIGIN_LABELS = { tavily: "Tavily search", url_import: "URL import", csv_import: "CSV import", manual: "Entered manually" } as const;
export const ROLE_LABELS = { admin: "Admin", manager: "Manager", salesperson: "Salesperson" } as const;
export const RUN_STATUS_LABELS = { queued: "Queued", running: "Running", completed: "Completed", partial: "Partly completed", failed: "Failed", cancelled: "Cancelled" } as const;
export const JOB_STATUS_LABELS = { queued: "Queued", running: "Running", retrying: "Waiting to retry", succeeded: "Succeeded", partial: "Partly completed", cancelled: "Cancelled", dead_letter: "Failed" } as const;
export const DECISION_LABELS = { pending: "Pending", needs_review: "To review", accepted: "Accepted", rejected: "Rejected", error: "Error" } as const;
export const FREQUENCY_LABELS = { manual: "Manual", daily: "Daily", weekly: "Weekly", monthly: "Monthly" } as const;
export const FIELD_LABELS: Record<string, string> = {
  name: "Name", website: "Website", phone: "Phone", email: "Email", emirate: "Emirate", description: "Description", address: "Address", segment: "Segment",
};
