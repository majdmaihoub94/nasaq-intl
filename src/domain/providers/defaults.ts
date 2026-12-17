/** Starting limits for a new organisation. Admins change them in Settings. */
export const PROVIDER_DEFAULTS = {
  tavily: {
    label: "Tavily",
    description: "Web search",
    dailyCreditBudget: 50,
    // Tavily's free plan includes 1,000 credits a month.
    monthlyCreditBudget: 900,
    unitCostUsd: 0.008,
    // The free plan allows 100 requests a minute.
    requestsPerMinute: 60,
  },
} as const;
