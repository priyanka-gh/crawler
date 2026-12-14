import { describe, expect, it } from "vitest";
import { normalizeUrl, siteKey } from "../src/crawler/url.ts";

describe("normalizeUrl", () => {
  it.each([
    ["HTTP://Example.COM:80/a/../b", "http://example.com/b"],
    ["https://example.com:443/", "https://example.com/"],
    ["https://user:pw@example.com/x", "https://example.com/x"],
    ["https://example.com/x#section", "https://example.com/x"],
    ["https://example.com/x?", "https://example.com/x"],
    ["https://example.com/x?q=1", "https://example.com/x?q=1"],
    ["  https://example.com  ", "https://example.com/"],
  ])("%s → %s", (input, expected) => {
    expect(normalizeUrl(input)).toBe(expected);
  });

  it("resolves relative links against a base", () => {
    expect(normalizeUrl("../y?z=1#f", "https://a.com/dir/page")).toBe(
      "https://a.com/y?z=1",
    );
  });

  it.each([
    "mailto:a@b.c",
    "javascript:void(0)",
    "ftp://a.com/",
    "not a url",
    "",
  ])("rejects %j", (input) => {
    expect(normalizeUrl(input)).toBeNull();
  });
});

describe("siteKey", () => {
  it("treats www. and the bare domain as one site", () => {
    expect(siteKey("www.example.com")).toBe(siteKey("example.com"));
    expect(siteKey("shop.example.com")).toBe("shop.example.com");
  });
});
