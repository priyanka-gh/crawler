import { describe, expect, it } from "vitest";
import type { PageResult } from "../types";
import {
  DEFAULT_VIEW,
  highlightParts,
  isFiltered,
  parseSearch,
  sortResults,
  viewResults,
} from "./resultsView";

const result = (overrides: Partial<PageResult>): PageResult => ({
  url: "https://a.test/x",
  finalUrl: "https://a.test/x",
  depth: 1,
  statusCode: 200,
  contentType: "text/html",
  fetchedAt: "2026-12-14T00:00:00Z",
  fields: {},
  error: null,
  ...overrides,
});

const urls = (results: PageResult[]) =>
  results.map((r) => r.url.replace("https://a.test", ""));

describe("parseSearch", () => {
  it("splits words, phrases and exclusions", () => {
    expect(parseSearch(`  Blog  "Technical SEO" -docs -"price list" `)).toEqual(
      {
        include: ["blog", "technical seo"],
        exclude: ["docs", "price list"],
      },
    );
    expect(parseSearch("")).toEqual({ include: [], exclude: [] });
    expect(parseSearch(`"" - "unclosed phrase`)).toEqual({
      include: ["-", "unclosed phrase"],
      exclude: [],
    });
    expect(parseSearch("e-e-a-t")).toEqual({
      include: ["e-e-a-t"],
      exclude: [],
    });
  });
});

describe("viewResults", () => {
  const results = [
    result({ url: "https://a.test/", depth: 0, fields: { title: "Home" } }),
    result({
      url: "https://a.test/blog/seo-audit",
      fields: { title: "Technical SEO Audit Guide", tags: ["seo", "audit"] },
    }),
    result({
      url: "https://a.test/blog/eeat",
      fields: { title: "E-E-A-T Checklist", tags: ["seo"] },
    }),
    result({ url: "https://a.test/docs/seo", fields: { title: "SEO docs" } }),
    result({ url: "https://a.test/gone", statusCode: 404, fields: {} }),
    result({
      url: "https://a.test/private",
      statusCode: null,
      error: "Blocked by robots.txt",
      depth: 2,
    }),
  ];
  const fields = ["title", "tags"];
  const view = (options: Partial<typeof DEFAULT_VIEW>) =>
    urls(viewResults(results, fields, { ...DEFAULT_VIEW, ...options }));

  it("needs every word, in any order, and drops excluded ones", () => {
    expect(view({ query: "seo blog" })).toEqual([
      "/blog/seo-audit",
      "/blog/eeat",
    ]);
    expect(view({ query: "audit SEO" })).toEqual(["/blog/seo-audit"]);
    expect(view({ query: "seo -docs" })).toEqual([
      "/blog/seo-audit",
      "/blog/eeat",
    ]);
    expect(view({ query: '"audit guide"' })).toEqual(["/blog/seo-audit"]);
    expect(view({ query: '"guide audit"' })).toEqual([]);
  });

  it("searches status codes and errors", () => {
    expect(view({ query: "404" })).toEqual(["/gone"]);
    expect(view({ query: "robots" })).toEqual(["/private"]);
  });

  it("limits the search to the URL or one field", () => {
    expect(view({ query: "seo", scope: "url" })).toEqual([
      "/blog/seo-audit",
      "/docs/seo",
    ]);
    expect(view({ query: "seo", scope: "field:tags" })).toEqual([
      "/blog/seo-audit",
      "/blog/eeat",
    ]);
    expect(view({ query: "home", scope: "field:tags" })).toEqual([]);
  });

  it("filters by outcome and depth", () => {
    expect(view({ outcome: "failed" })).toEqual(["/gone"]);
    expect(view({ outcome: "skipped" })).toEqual(["/private"]);
    expect(view({ depth: 0 })).toEqual(["/"]);
    expect(view({ depth: 2, query: "private" })).toEqual(["/private"]);
  });

  it("says when results are hidden, not just reordered", () => {
    expect(isFiltered(DEFAULT_VIEW)).toBe(false);
    expect(isFiltered({ ...DEFAULT_VIEW, query: "  " })).toBe(false);
    expect(isFiltered({ ...DEFAULT_VIEW, sort: "depth" })).toBe(false);
    expect(isFiltered({ ...DEFAULT_VIEW, query: "-x" })).toBe(true);
    expect(isFiltered({ ...DEFAULT_VIEW, depth: 0 })).toBe(true);
  });
});

describe("sortResults", () => {
  const results = [
    result({ url: "https://a.test/c", depth: 2, fields: { n: "item 10" } }),
    result({ url: "https://a.test/a", depth: 0, fields: { n: "item 9" } }),
    result({ url: "https://a.test/d", depth: 1, fields: {} }),
    result({
      url: "https://a.test/b",
      depth: 1,
      statusCode: 404,
      fields: { n: "Item 1" },
    }),
    result({
      url: "https://a.test/e",
      depth: 1,
      statusCode: null,
      error: "Blocked by robots.txt",
    }),
  ];
  const sorted = (
    ...args: Parameters<typeof sortResults> extends [unknown, ...infer Rest]
      ? Rest
      : never
  ) => urls(sortResults(results, ...args));

  it("sorts by depth, keeping crawl order for ties", () => {
    expect(sorted("depth", "asc")).toEqual(["/a", "/d", "/b", "/e", "/c"]);
    expect(sorted("depth", "desc")).toEqual(["/c", "/d", "/b", "/e", "/a"]);
  });

  it("sorts text naturally and puts empty values last both ways", () => {
    expect(sorted("field:n", "asc")).toEqual(["/b", "/a", "/c", "/d", "/e"]);
    expect(sorted("field:n", "desc")).toEqual(["/c", "/a", "/b", "/d", "/e"]);
  });

  it("sorts by URL, result and crawl order", () => {
    expect(sorted("url", "asc")).toEqual(["/a", "/b", "/c", "/d", "/e"]);
    expect(sorted("result", "asc")).toEqual(["/c", "/a", "/d", "/b", "/e"]);
    expect(sorted("order", "desc")).toEqual(["/e", "/b", "/d", "/a", "/c"]);
    expect(urls(results)).toEqual(["/c", "/a", "/d", "/b", "/e"]); // not mutated
  });
});

describe("highlightParts", () => {
  it("marks every match, ignoring case and merging overlaps", () => {
    expect(highlightParts("SEO audit: seo", ["seo", "o audit"])).toEqual([
      { text: "SEO audit", match: true },
      { text: ": ", match: false },
      { text: "seo", match: true },
    ]);
    expect(highlightParts("plain", [])).toEqual([
      { text: "plain", match: false },
    ]);
  });
});
