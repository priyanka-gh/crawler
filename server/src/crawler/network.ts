import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent } from "undici";

/**
 * Addresses a public crawler must never reach: loopback, private networks,
 * link-local (including cloud metadata at 169.254.169.254), carrier-grade NAT,
 * multicast, documentation and other reserved ranges.
 */
const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 96], // unspecified, loopback and IPv4-compatible
  ["64:ff9b::", 96], // NAT64
  ["64:ff9b:1::", 48],
  ["100::", 64], // discard
  ["2001::", 23], // IETF protocol assignments, Teredo
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const) {
  blocked.addSubnet(network, prefix, "ipv6");
}

export function isBlockedAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return blocked.check(address, "ipv4");
  if (version === 6) {
    // An IPv4-mapped address (::ffff:10.0.0.1) is judged by its IPv4 part.
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped) return blocked.check(mapped[1], "ipv4");
    return blocked.check(address, "ipv6");
  }
  return true; // not an IP at all: refuse rather than guess
}

export class BlockedAddressError extends Error {
  constructor(host: string, address?: string) {
    super(
      address && address !== host
        ? `Blocked: ${host} resolves to a private or reserved address (${address})`
        : `Blocked: ${host} is a private or reserved address`,
    );
    this.name = "BlockedAddressError";
  }
}

export function isBlockedError(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (e instanceof BlockedAddressError) return true;
  }
  return false;
}

/**
 * Throws if the URL's host is written as a blocked IP or is a localhost name.
 * Needed alongside the DNS check because sockets skip DNS for IP literals.
 */
export function assertPublicHost(url: URL): void {
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) {
    throw new BlockedAddressError(host);
  }
  if (isIP(host) && isBlockedAddress(host)) throw new BlockedAddressError(host);
}

/**
 * A DNS lookup for sockets that fails when any resolved address is blocked.
 * Checking at connect time (not before the request) means a hostname can't
 * pass a check and then re-resolve to an internal address (DNS rebinding).
 */
export const publicOnlyLookup: LookupFunction = (
  hostname,
  options,
  callback,
) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    const list = addresses as unknown as LookupAddress[];
    const bad = list.find((entry) => isBlockedAddress(entry.address));
    if (bad)
      return callback(new BlockedAddressError(hostname, bad.address), "", 0);
    if (list.length === 0) {
      return callback(new Error(`No addresses for ${hostname}`), "", 0);
    }
    if (options.all) {
      // Node's socket code passes `all: true` and expects the whole list.
      (callback as unknown as (e: null, a: LookupAddress[]) => void)(
        null,
        list,
      );
    } else {
      callback(null, list[0].address, list[0].family);
    }
  });
};

/** Connection pools: one that refuses private addresses, one that doesn't. */
export const publicAgent = new Agent({ connect: { lookup: publicOnlyLookup } });
export const openAgent = new Agent();
