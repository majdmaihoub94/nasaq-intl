/** Version 1 of the scoring rules. Stored at setup, applied from Phase 2. */
export const DEFAULT_SCORING_RULES = {
  companyFit: { serviceCompatibility: 25, customerSegment: 20, partnershipPotential: 20, projectPortfolio: 20, geography: 15 },
  buyingIntent: { activeProject: 35, projectStage: 25, procurementEvidence: 20, recentActivity: 10, confirmedInterest: 10 },
  priorityWeights: { companyFit: 0.55, buyingIntent: 0.35, contactReadiness: 0.1 },
} as const;
