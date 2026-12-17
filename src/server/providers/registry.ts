import type { DiscoveryProvider as ProviderId } from "@/server/db/types";
import { claude } from "./ai/claude";
import { apollo } from "./contacts/apollo";
import { hunter } from "./contacts/hunter";
import { tavily } from "./discovery/tavily";
import { firecrawl } from "./web/firecrawl";

/** Every external service, for settings and budgets. One that is missing here does not compile. */
const providers: Record<ProviderId, { configurationProblem(): string | null }> = { tavily, firecrawl, anthropic: claude, apollo, hunter };

export const listProviders = () => (Object.keys(providers) as ProviderId[]).map((id) => ({ id, configurationProblem: () => providers[id].configurationProblem() }));
