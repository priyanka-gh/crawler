import { describe, expect, it } from "vitest";
import { checkSelector, parsePage } from "../src/crawler/extract.ts";

const html = `<html><head><title> Hello
  World </title><base href="/sub/"></head><body>
  <h1>Head</h1>
  <a class="p" href="x">X</a><a class="p" href="https://other.test/y#z">Y</a>
  <a href="z" rel="nofollow">Z</a><a href="mailto:q@r.s">Mail</a><a href="x">X again</a>
  <img src="i.png"></body></html>`;

describe("parsePage", () => {
  const page = parsePage(html, "https://site.test/page", [
    { name: "title", selector: "title" },
    { name: "missing", selector: ".nope" },
    { name: "image", selector: "img", attribute: "src" },
    { name: "products", selector: "a.p", multiple: true },
    { name: "none", selector: ".nope", multiple: true },
  ]);

  it("extracts text with whitespace collapsed, or null when nothing matches", () => {
    expect(page.fields.title).toBe("Hello World");
    expect(page.fields.missing).toBeNull();
  });

  it("makes href and src attributes absolute, using <base>", () => {
    expect(page.fields.image).toBe("https://site.test/sub/i.png");
  });

  it("returns every match for multiple fields", () => {
    expect(page.fields.products).toEqual(["X", "Y"]);
    expect(page.fields.none).toEqual([]);
  });

  it("collects unique crawlable links, skipping nofollow and mailto", () => {
    expect(page.links).toEqual([
      "https://site.test/sub/x",
      "https://other.test/y",
    ]);
    expect(page.nofollow).toBe(false);
  });

  it("honours <meta name=robots content=nofollow>, in any case", () => {
    const meta = '<meta name="ROBOTS" content="noindex, NOFOLLOW">';
    expect(parsePage(meta, "https://site.test/", []).nofollow).toBe(true);
  });
});

describe("checkSelector", () => {
  it("accepts valid selectors and explains invalid ones", () => {
    expect(checkSelector("div > .a, h1")).toBeNull();
    expect(checkSelector("div >>> [")).toEqual(expect.any(String));
  });
});
