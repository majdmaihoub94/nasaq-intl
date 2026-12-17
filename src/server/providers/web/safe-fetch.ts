import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";

/** Addresses that are not on the public internet, where internal services and cloud metadata live. */
const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) blocked.addSubnet(address, prefix, "ipv6");
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  // Only global unicast. This leaves out loopback, private, link-local and IPv4-mapped forms.
  return family === 6 && global6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}

export class UnsafeAddress extends Error {
  override readonly name = "UnsafeAddress";
}

type Resolve = (hostname: string) => Promise<LookupAddress[]>;
const resolveHost: Resolve = (hostname) => new Promise((resolve, reject) => dnsLookup(hostname, { all: true, verbatim: true }, (error, list) => (error ? reject(error) : resolve(list))));

/** Refuses anything but a plain web address on the usual ports. */
export function assertPublicUrl(url: URL): void {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new UnsafeAddress("Only web addresses can be read");
  if (url.username || url.password) throw new UnsafeAddress("The address contains credentials");
  if (url.port) throw new UnsafeAddress("The address uses an unusual port");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) throw new UnsafeAddress("The address is not a domain name");
  if (!host.includes(".") || /\.(?:local|internal|localhost|home|lan|intranet|corp|test)$/i.test(host)) throw new UnsafeAddress("The address is not public");
}

/** Every address a name resolves to must be public. One private answer among several is an attack. */
export async function resolvePublic(hostname: string, resolve: Resolve = resolveHost): Promise<LookupAddress[]> {
  const addresses = await resolve(hostname);
  if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) throw new UnsafeAddress("The address is not public");
  return addresses;
}

interface Options { signal: AbortSignal; maxBytes: number; timeoutMs: number; userAgent: string; resolve?: Resolve }

function requestOnce(url: URL, addresses: LookupAddress[], options: Options): Promise<{ status: number; location: string | null; text: string }> {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? https : http).request(url, {
      method: "GET",
      headers: { "User-Agent": options.userAgent, Accept: "text/plain, */*;q=0.1", "Accept-Encoding": "identity" },
      signal: options.signal,
      agent: false,
      // Connects to the address that was checked. Resolving again could return a different one.
      lookup: (_host, lookupOptions, callback) => {
        if (lookupOptions.all) return (callback as unknown as (e: null, list: LookupAddress[]) => void)(null, addresses);
        callback(null, addresses[0]!.address, addresses[0]!.family);
      },
    }, (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const finish = () => resolve({ status: response.statusCode ?? 0, location: response.headers.location ?? null, text: Buffer.concat(chunks).toString("utf8") });
      response.on("data", (chunk: Buffer) => {
        chunks.push(size + chunk.length > options.maxBytes ? chunk.subarray(0, options.maxBytes - size) : chunk);
        size += chunk.length;
        if (size >= options.maxBytes) {
          finish();
          response.destroy();
        }
      });
      response.on("end", finish);
      response.on("error", reject);
    });
    request.on("error", reject);
    request.end();
  });
}

/** Reads a small text file from the public internet. Redirects are followed by hand so that each target is checked. */
export async function safeFetchText(input: string, options: Options): Promise<{ status: number; text: string }> {
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs)]);
  let url = new URL(input);
  for (let hop = 0; hop <= 5; hop++) {
    assertPublicUrl(url);
    const response = await requestOnce(url, await resolvePublic(url.hostname, options.resolve), { ...options, signal });
    if (response.status >= 300 && response.status < 400 && response.location) {
      url = new URL(response.location, url);
      continue;
    }
    return { status: response.status, text: response.text };
  }
  throw new UnsafeAddress("Too many redirects");
}
