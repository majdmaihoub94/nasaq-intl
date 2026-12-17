import type { Language, SearchDepth } from "@/domain/discovery/plan";
import type { DiscoveryProvider as ProviderId } from "@/server/db/types";

export type { ProviderId };

export interface DiscoveryRequest {
  query: string;
  language: Language;
  depth: SearchDepth;
  maxResults: number;
  excludedDomains: string[];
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
