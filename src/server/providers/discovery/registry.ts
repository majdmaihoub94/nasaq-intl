import { tavily } from "./tavily";
import type { DiscoveryProvider, ProviderId } from "./types";

/** A provider that is missing here does not compile. */
const providers: Record<ProviderId, DiscoveryProvider> = { tavily };

export const getProvider = (id: ProviderId): DiscoveryProvider => providers[id];
export const listProviders = (): DiscoveryProvider[] => Object.values(providers);
