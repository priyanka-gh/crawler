import { describe, expect, it } from "vitest";
import { parseRobots, RobotsRules } from "../src/crawler/robots.ts";

const url = (path: string) => new URL(`https://site.test${path}`);

describe("parseRobots", () => {
  const rules = parseRobots(
    [
      "User-agent: *",
      "Disallow: /private",
      "Allow: /private/ok",
      "Disallow: /*.pdf$",
      "Allow: /tie",
      "Disallow: /tie",
    ].join("\n"),
    "crawler",
  );

  it.each([
    ["/", true],
    ["/private/x", false],
    ["/private/ok/1", true], // the longer Allow wins
    ["/docs/a.pdf", false], // * and $ work
    ["/docs/a.pdf?download=1", true], // $ anchors the end
    ["/tie", true], // equal length: Allow wins
    ["/robots.txt", true], // always allowed
  ])("%s allowed: %s", (path, allowed) => {
    expect(rules.isAllowed(url(path))).toBe(allowed);
  });

  it("uses the group naming the crawler over *, and reads Crawl-delay", () => {
    const text =
      "User-agent: *\nDisallow: /\n\nUser-agent: Crawler\nUser-agent: other\nDisallow:\nCrawl-delay: 2\n";
    const ours = parseRobots(text, "crawler");
    expect(ours.isAllowed(url("/anything"))).toBe(true); // empty Disallow allows all
    expect(ours.crawlDelayMs).toBe(2000);
    expect(parseRobots(text, "someone-else").isAllowed(url("/anything"))).toBe(
      false,
    );
  });

  it("caps Crawl-delay at 60 seconds", () => {
    expect(
      parseRobots("User-agent: *\nCrawl-delay: 3600\n", "crawler").crawlDelayMs,
    ).toBe(60_000);
  });

  it("ignores comments and junk, such as an HTML page served as robots.txt", () => {
    const html =
      "<!doctype html><html><style>a{color:red}</style># Disallow: /";
    expect(parseRobots(html, "crawler").isAllowed(url("/x"))).toBe(true);
  });

  it("matches non-ASCII rules against percent-encoded paths", () => {
    const r = parseRobots("User-agent: *\nDisallow: /café\n", "crawler");
    expect(r.isAllowed(url("/café/menu"))).toBe(false);
  });

  it("stays fast on a pathological wildcard pattern", () => {
    const r = parseRobots(
      `User-agent: *\nDisallow: /${"*a".repeat(40)}b\n`,
      "crawler",
    );
    const start = performance.now();
    r.isAllowed(url(`/${"a".repeat(2000)}`));
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe("RobotsRules.disallowAll", () => {
  it("blocks everything and says why", () => {
    const r = RobotsRules.disallowAll("robots.txt unavailable (HTTP 503)");
    expect(r.isAllowed(url("/"))).toBe(false);
    expect(r.unavailableReason).toMatch(/503/);
  });
});
