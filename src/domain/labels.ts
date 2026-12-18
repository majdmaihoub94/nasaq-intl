export const STAGE_LABELS = {
  discovered: "Discovered", research_pending: "Shortlisted for research", qualified: "Qualified", contact_identified: "Contact identified",
  ready_for_outreach: "Ready for outreach", contacted: "Contacted", responded: "Responded", meeting_scheduled: "Meeting scheduled",
  requirements_collected: "Requirements collected", proposal_requested: "Proposal requested", proposal_submitted: "Proposal submitted",
  negotiation: "Negotiation", won: "Won", lost: "Lost", nurture: "Nurture", disqualified: "Disqualified",
} as const;

export const LAWFUL_BASIS_LABELS = {
  not_assessed: "Not assessed", legitimate_interest: "Legitimate business interest", consent: "Consent given", existing_relationship: "Existing business relationship",
} as const;
export const EMAIL_STATUS_LABELS = { verified: "Verified", unverified: "Not verified", invalid: "Does not exist", unknown: "Not checked" } as const;
export const EMAIL_ORIGIN_LABELS = { provider: "Found by a provider", guessed: "Guessed from the company's pattern", manual: "Entered by a person", website: "From the company website" } as const;
export const EMAIL_CHECK_LABELS = {
  valid: "Mailbox exists", invalid: "Mailbox does not exist", accept_all: "The server accepts any address, so it cannot be confirmed", webmail: "Personal webmail address",
  disposable: "Disposable address", unknown: "The verifier could not tell",
} as const;
export const CHANNEL_LABELS = { email: "Email", phone: "Phone call", linkedin: "LinkedIn message", whatsapp: "WhatsApp", in_person: "In person" } as const;
export const DRAFT_STATUS_LABELS = { draft: "Draft", approved: "Approved", rejected: "Discarded" } as const;
export const TASK_STATUS_LABELS = { open: "Open", done: "Done", cancelled: "Cancelled" } as const;
export const CONTACT_ORIGIN_LABELS = { verified_professional: "Verified professional", unverified: "Unverified", public_company: "Company website", licensed_provider: "Contact provider", manual: "Entered by a person" } as const;

export const ORIGIN_LABELS = { tavily: "Tavily search", url_import: "URL import", csv_import: "CSV import", manual: "Entered manually", website: "Company website", public_web: "Public web and social media" } as const;
export const ROLE_LABELS = { admin: "Admin", manager: "Manager", salesperson: "Salesperson" } as const;
export const RUN_STATUS_LABELS = { queued: "Queued", running: "Running", completed: "Completed", partial: "Partly completed", failed: "Failed", cancelled: "Cancelled" } as const;
export const JOB_STATUS_LABELS = { queued: "Queued", running: "Running", retrying: "Waiting to retry", succeeded: "Succeeded", partial: "Partly completed", cancelled: "Cancelled", dead_letter: "Failed" } as const;
export const DECISION_LABELS = { pending: "Pending", needs_review: "To review", accepted: "Accepted", rejected: "Rejected", error: "Error" } as const;
export const FREQUENCY_LABELS = { manual: "Manual", daily: "Daily", weekly: "Weekly", monthly: "Monthly" } as const;
export const FIELD_LABELS: Record<string, string> = {
  name: "Name", website: "Website", phone: "Phone", email: "Email", emirate: "Emirate", description: "Description", address: "Address", segment: "Segment",
  industry: "Industry", service: "Service", customer_focus: "Customers", positioning: "Positioning", project: "Project", partnership: "Partnership", person: "Person",
  news: "News", automation_need: "Possible automation need", automation_capability: "Existing automation capability", competing_service: "Competing service",
  interest: "Confirmed interest", note: "Note",
};

export const FACTOR_LABELS: Record<string, string> = {
  service_compatibility: "Fits our services", customer_segment: "Fits the segment", partnership_potential: "Repeat partnership", project_portfolio: "Relevant projects", geography: "Location",
  active_project: "Active project", project_stage: "Suitable project stage", procurement: "Procurement or requirements", recent_activity: "Recent activity", confirmed_interest: "Confirmed interest",
};
export const FACTOR_STATE_LABELS = { supported: "Supported", partial: "Partly supported", against: "Evidence against", conflicting: "Conflicting evidence", unknown: "Unknown" } as const;
export const STRENGTH_LABELS = { strong: "Supports", partial: "Partly supports", against: "Counts against" } as const;
export const READINESS_LABELS: Record<string, string> = {
  decision_maker: "Decision-maker identified", role_verified: "Role verified", email_verified: "Business email verified", phone_available: "Business phone available",
  existing_relationship: "Existing relationship", permitted_channel: "Permitted outreach channel",
};
export const PROJECT_STAGE_LABELS = {
  concept: "Concept", architecture: "Architecture", interior_design: "Interior design", technical_specification: "Technical specification", mep_design: "MEP design", procurement: "Procurement",
  construction: "Construction", finishing: "Finishing", handover: "Handover", completed: "Completed", unknown: "Stage unknown",
} as const;
export const PAGE_KIND_LABELS = { home: "Home", about: "About", services: "Services", portfolio: "Portfolio", project: "Project", contact: "Contact", team: "Team", news: "News", careers: "Careers", web_mention: "Public mention", social: "Social media" } as const;
export const PAGE_STATUS_LABELS = { pending: "Waiting", fetched: "Read", failed: "Not read", skipped: "Skipped" } as const;
export const TRIGGER_LABELS = { manual: "Requested", bulk: "Bulk request", automatic: "Automatic" } as const;
