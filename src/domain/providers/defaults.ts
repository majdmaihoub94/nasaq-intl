/** Starting limits for a new organisation. Admins change them in Settings. */
export const PROVIDER_DEFAULTS = {
  tavily: {
    label: "Tavily",
    description: "Web search",
    unit: "credit",
    dailyCreditBudget: 50,
    // Tavily's free plan includes 1,000 credits a month.
    monthlyCreditBudget: 900,
    unitCostUsd: 0.008,
    // The free plan allows 100 requests a minute.
    requestsPerMinute: 60,
  },
  firecrawl: {
    label: "Firecrawl",
    description: "Website reading",
    unit: "credit",
    dailyCreditBudget: 100,
    // The free plan includes 1,000 credits a month and 10 requests a minute.
    monthlyCreditBudget: 900,
    unitCostUsd: 0.005,
    requestsPerMinute: 10,
  },
  anthropic: {
    label: "Claude",
    description: "Evidence extraction and advice",
    // Claude is billed by token. Counting in US cents keeps its budget readable.
    unit: "US cent",
    dailyCreditBudget: 500,
    monthlyCreditBudget: 5_000,
    unitCostUsd: 0.01,
    requestsPerMinute: 20,
  },
} as const;
