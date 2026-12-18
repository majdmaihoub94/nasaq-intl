import type { Language, SearchDepth } from "@/domain/discovery/plan";
/** Providers that can search for companies. */
export type ProviderId = "tavily";

export interface DiscoveryRequest {
  query: string;
  language: Language;
  depth: SearchDepth;
  maxResults: number;
  excludedDomains: string[];
  /** Only these sites, when given. */
  includedDomains?: string[];
  /** Only results published within this period. Pages without a date are left out. */
  timeRange?: "month" | "year";
  /** Longer excerpts for research. Discovery keeps the default. */
  snippetLength?: number;
}

export interface DiscoveryItem {
  title: string;
  url: string;
  snippet: string;
  score: number | null;
}

export interface DiscoveryResponse {
  items: DiscoveryItem[];
  /** Null when the provider did not report a figure. The estimate then stands. */
  actualCredits: number | null;
  requestId: string | null;
  httpStatus: number;
}

/** What a discovery source must provide. The run handler knows nothing else about it. */
export interface DiscoveryProvider {
  readonly id: ProviderId;
  readonly operation: string;
  readonly maxResultsPerRequest: number;
  /** Null when ready. Otherwise what an administrator must do. */
  configurationProblem(): string | null;
  estimateCredits(depth: SearchDepth): number;
  /** Throws ProviderError for every failure. */
  search(request: DiscoveryRequest, signal: AbortSignal): Promise<DiscoveryResponse>;
}
