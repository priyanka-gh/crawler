import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_CRAWLER_CONFIG } from "../src/config.ts";
import { describeError } from "../src/crawler/errors.ts";
import { fetchPage } from "../src/crawler/fetchPage.ts";

// Every test server is on 127.0.0.1, so to test that *each redirect hop* is
// checked, pretend 127.0.0.1 is public and only the path /internal is private.
vi.mock("../src/crawler/network.ts", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("../src/crawler/network.ts")>();
  return {
    ...real,
    publicAgent: real.openAgent,
    assertPublicHost: (url: URL) => {
      if (url.pathname.startsWith("/internal")) {
        throw new real.BlockedAddressError("internal.example");
      }
    },
  };
});

describe("redirects with private networks blocked", () => {
  let base = "";
  const requested: string[] = [];
  const server = createServer((req, res) => {
    requested.push(req.url ?? "");
    const hops: Record<string, string> = {
      "/to-internal": "/internal/admin",
      "/loop": "/loop",
      "/to-mailto": "mailto:a@b.c",
      "/chain": "/final",
    };
    const location = hops[req.url ?? ""];
    if (location) {
      res.writeHead(302, { location });
      return res.end();
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<title>ok</title>");
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  const fetchIt = (path: string) =>
    fetchPage(`${base}${path}`, {
      ...DEFAULT_CRAWLER_CONFIG,
      allowPrivateNetworks: false,
      retries: 0,
      signal: new AbortController().signal,
    });

  it("follows redirects to allowed hosts and reports the final URL", async () => {
    const page = await fetchIt("/chain");
    expect(page.status).toBe(200);
    expect(page.finalUrl).toBe(`${base}/final`);
  });

  it("checks every hop: a redirect to a private address is refused", async () => {
    const error = await fetchIt("/to-internal").catch((e) => e);
    expect(describeError(error)).toMatch(/^Blocked: internal\.example/);
    expect(requested).not.toContain("/internal/admin");
  });

  it("stops after 5 redirects", async () => {
    const error = await fetchIt("/loop").catch((e) => e);
    expect(describeError(error)).toBe("More than 5 redirects");
  });

  it("refuses redirects to non-http URLs", async () => {
    const error = await fetchIt("/to-mailto").catch((e) => e);
    expect(describeError(error)).toMatch(/unsupported URL: mailto:/);
  });
});
