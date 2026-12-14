import { describe, expect, it } from "vitest";
import type { PageResult } from "../types";
import { toCsv } from "./exportResults";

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

describe("toCsv", () => {
  const csv = toCsv(
    [
      result({
        fields: {
          title: 'Say "hi", ok',
          price: '=HYPERLINK("http://evil")',
          tags: ["oak", "in stock"],
          change: "-5",
          note: "-2+3+cmd",
        },
      }),
      result({
        url: "https://a.test/y",
        finalUrl: null,
        statusCode: null,
        error: "Request timed out",
      }),
    ],
    ["title", "price", "tags", "change", "note"],
  );
  const [header, first, ...rest] = csv.slice(1).split("\r\n");

  it("starts with a UTF-8 byte-order mark for Excel", () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });

  it("has the base columns then one per field", () => {
    expect(header).toBe(
      "url,final_url,depth,status_code,content_type,fetched_at,error,title,price,tags,change,note",
    );
  });

  it("quotes cells with commas, quotes and line breaks", () => {
    expect(first).toContain('"Say ""hi"", ok"');
    expect(first).toContain('"oak\nin stock"');
  });

  it("stops scraped text from running as a spreadsheet formula", () => {
    expect(first).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(first).toContain(",'-2+3+cmd");
    expect(first).toContain(",-5,"); // plain numbers are left alone
  });

  it("leaves empty values blank", () => {
    expect(rest.join("\r\n")).toBe(
      "https://a.test/y,,1,,text/html,2026-12-14T00:00:00Z,Request timed out,,,,,",
    );
  });
});
