import { tavily } from "./tavily";
import type { DiscoveryProvider, ProviderId } from "./types";

/** A provider that is missing here does not compile. */
const providers: Record<ProviderId, DiscoveryProvider> = { tavily };

export const getProvider = (id: string): DiscoveryProvider => {
  if (!Object.hasOwn(providers, id)) throw new Error(`${id} does not search for companies`);
  return providers[id as ProviderId];
};
