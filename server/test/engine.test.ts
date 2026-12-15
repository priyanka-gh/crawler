import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CRAWLER_CONFIG } from "../src/config.ts";
import { runCrawl } from "../src/crawler/engine.ts";
import type { CrawlSettings, PageResult } from "../src/crawls/types.ts";
import { startFixtureSite, type FixtureSite } from "./helpers/fixtureSite.ts";

const config = {
  ...DEFAULT_CRAWLER_CONFIG,
  requestTimeoutMs: 1000,
  retries: 1,
  allowPrivateNetworks: true,
};

async function crawl(
  settings: Partial<CrawlSettings> & Pick<CrawlSettings, "startUrls">,
  signal = new AbortController().signal,
) {
  const results: PageResult[] = [];
  await runCrawl(
    {
      maxDepth: 2,
      maxPages: 100,
      sameDomain: true,
      concurrency: 4,
      delayMs: 0,
      fields: [{ name: "title", selector: "title" }],
      ...settings,
    },
    {
      config,
      onResult: (result) => {
        results.push(result);
      },
    },
    signal,
  );
  const byPath = Object.fromEntries(
    results.map((result) => [new URL(result.url).pathname, result]),
  );
  return { results, byPath };
}

describe("a full crawl of the fixture site", () => {
  let site: FixtureSite;
  let run: Awaited<ReturnType<typeof crawl>>;

  beforeAll(async () => {
    site = await startFixtureSite();
    run = await crawl({
      startUrls: [`${site.base}/`],
      fields: [
        { name: "title", selector: "title" },
        { name: "heading", selector: "h1.t" },
        { name: "links", selector: "a", attribute: "href", multiple: true },
      ],
    });
  });
  afterAll(() => site.close());

  it("fetches each URL once, collapsing fragments", () => {
    const urls = run.results.map((r) => r.url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(site.hits.filter((h) => h.path === "/a")).toHaveLength(1);
  });

  it("stops at the depth limit", () => {
    expect(run.byPath["/c"].depth).toBe(2);
    expect(run.byPath["/d"]).toBeUndefined();
    expect(site.hits.some((h) => h.path === "/d")).toBe(false);
  });

  it("never requests URLs robots.txt disallows", () => {
    expect(site.hits.some((h) => h.path === "/private/secret")).toBe(false);
    expect(run.byPath["/private/ok"].statusCode).toBe(200);
  });

  it("doesn't follow off-site, nofollow, mailto or meta-nofollow links", () => {
    expect(run.results.some((r) => r.url.includes("other.invalid"))).toBe(
      false,
    );
    expect(
      site.hits.some((h) => h.path === "/skipme" || h.path === "/hidden"),
    ).toBe(false);
  });

  it("records redirects with their final URL", () => {
    expect(run.byPath["/redirect"].finalUrl).toBe(`${site.base}/b`);
    expect(run.byPath["/redirect"].fields.title).toBe("Page B");
  });

  it("retries a 503 and records the recovered page", () => {
    expect(run.byPath["/flaky"].statusCode).toBe(200);
    expect(site.hits.filter((h) => h.path === "/flaky")).toHaveLength(2);
  });

  it("records 404s, non-HTML and timeouts with what happened", () => {
    expect(run.byPath["/missing"].error).toBe("HTTP 404");
    expect(run.byPath["/file.pdf"]).toMatchObject({
      contentType: "application/pdf",
      fields: {},
    });
    expect(run.byPath["/slow"]).toMatchObject({
      statusCode: null,
      error: "Request timed out",
    });
  });

  it("extracts fields", () => {
    expect(run.byPath["/"].fields.heading).toBe("Home");
    expect(run.byPath["/a"].fields.links).toEqual([`${site.base}/c`]);
  });

  it("identifies itself with its User-Agent", () => {
    expect(site.hits.every((h) => h.userAgent === "crawler/0.1")).toBe(true);
  });
});

describe("limits and politeness", () => {
  let site: FixtureSite;
  beforeAll(async () => {
    site = await startFixtureSite();
  });
  afterAll(() => site.close());

  it("stops at maxPages and spaces requests to one host by delayMs", async () => {
    site.hits.length = 0;
    const { results } = await crawl({
      startUrls: [`${site.base}/many/1`],
      maxDepth: 10,
      maxPages: 4,
      delayMs: 250,
    });
    expect(results).toHaveLength(4);
    const pages = site.hits.filter((h) => h.path.startsWith("/many/"));
    const gaps = pages.slice(1).map((hit, i) => hit.at - pages[i].at);
    expect(gaps.every((gap) => gap >= 240)).toBe(true);
  });

  it("stops promptly when aborted, recording nothing in flight", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 600);
    const start = Date.now();
    const { results } = await crawl(
      {
        startUrls: [`${site.base}/many/1`],
        maxDepth: 10,
        maxPages: 50,
        delayMs: 400,
      },
      controller.signal,
    );
    expect(Date.now() - start).toBeLessThan(1500);
    expect(results.length).toBeLessThan(4);
  });

  it("treats every URL as disallowed when robots.txt answers 5xx", async () => {
    site.robots = "unavailable";
    try {
      // localhost is a different origin from 127.0.0.1, so robots.txt is fetched afresh.
      const { results } = await crawl({
        startUrls: [`http://localhost:${site.port}/`],
      });
      expect(results).toHaveLength(1);
      expect(results[0].error).toBe("robots.txt unavailable (HTTP 503)");
    } finally {
      site.robots = "normal";
    }
  });
});
