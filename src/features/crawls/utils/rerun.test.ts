import { describe, expect, it } from "vitest";
import type { CrawlSettings } from "../types";
import { copyToForm, readCopied, rerunRequest } from "./rerun";

const settings: CrawlSettings = {
  startUrls: ["https://www.example.com/blog/", "https://example.com/shop"],
  maxDepth: 1,
  maxPages: 30,
  sameDomain: false,
  concurrency: 2,
  delayMs: 1500,
  fields: [
    { name: "title", selector: "h1" },
    { name: "tags", selector: ".tag", multiple: true },
    {
      name: "description",
      selector: "meta[name=description]",
      attribute: "content",
    },
  ],
};

describe("re-running a crawl", () => {
  it("asks for exactly the same settings", () => {
    const request = rerunRequest(settings);
    expect(request).toEqual(settings);
    // A copy, so editing it can't change the original crawl's settings.
    expect(request.fields).not.toBe(settings.fields);
    expect(request.fields![0]).not.toBe(settings.fields[0]);
  });

  it("hands settings to the form through navigation state", () => {
    const state = copyToForm(settings);
    expect(readCopied(state)).toEqual({ settings, from: "example.com" });
    expect(readCopied(null)).toBeNull();
    expect(readCopied({ copyFrom: { settings: {} } })).toBeNull();
    expect(readCopied("junk")).toBeNull();
  });
});
