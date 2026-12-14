import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CRAWLER_CONFIG } from "../src/config.ts";
import { describeError } from "../src/crawler/errors.ts";
import { fetchPage } from "../src/crawler/fetchPage.ts";
import {
  assertPublicHost,
  BlockedAddressError,
  isBlockedAddress,
  publicOnlyLookup,
} from "../src/crawler/network.ts";
import { startFixtureSite, type FixtureSite } from "./helpers/fixtureSite.ts";

describe("isBlockedAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254", // cloud metadata
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "64:ff9b::a00:1",
    "not-an-ip",
  ])("blocks %s", (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each([
    "93.184.216.34",
    "1.1.1.1",
    "8.8.8.8",
    "2606:4700::1111",
    "::ffff:1.1.1.1",
  ])("allows %s", (address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });
});

describe("assertPublicHost", () => {
  it.each([
    "http://localhost/",
    "http://app.localhost/",
    "http://127.0.0.1:8080/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://0x7f000001/", // the URL parser turns this into 127.0.0.1
    "http://2130706433/",
    "http://169.254.169.254/latest/meta-data/",
  ])("refuses %s", (url) => {
    expect(() => assertPublicHost(new URL(url))).toThrow(BlockedAddressError);
  });

  it("lets public names through (their addresses are checked at connect time)", () => {
    expect(() =>
      assertPublicHost(new URL("https://example.com/")),
    ).not.toThrow();
  });
});

describe("publicOnlyLookup", () => {
  it("fails when a name resolves to a blocked address", async () => {
    const error = await new Promise<Error | null>((resolve) =>
      publicOnlyLookup("localhost", {}, (err) => resolve(err)),
    );
    expect(error).toBeInstanceOf(BlockedAddressError);
    expect(error?.message).toMatch(
      /localhost resolves to a private or reserved address/,
    );
  });
});

describe("fetchPage with private networks blocked", () => {
  let site: FixtureSite;
  beforeAll(async () => {
    site = await startFixtureSite();
  });
  afterAll(() => site.close());

  const options = (allowPrivateNetworks: boolean) => ({
    ...DEFAULT_CRAWLER_CONFIG,
    allowPrivateNetworks,
    retries: 2,
    signal: new AbortController().signal,
  });

  it("refuses at once, without retrying or sending a request", async () => {
    const before = site.hits.length;
    const start = Date.now();
    const error = await fetchPage(`${site.base}/a`, options(false)).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(BlockedAddressError);
    expect(describeError(error)).toBe(
      "Blocked: 127.0.0.1 is a private or reserved address",
    );
    expect(site.hits.length).toBe(before);
    expect(Date.now() - start).toBeLessThan(500);
  });

  it("refuses a name that resolves to loopback", async () => {
    const error = await fetchPage(
      `http://localhost:${site.port}/a`,
      options(false),
    ).catch((e) => e);
    expect(describeError(error)).toMatch(/^Blocked: localhost/);
  });

  it("works when private networks are allowed", async () => {
    const page = await fetchPage(`${site.base}/a`, options(true));
    expect(page.status).toBe(200);
  });
});
