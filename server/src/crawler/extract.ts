import { load, type CheerioAPI } from "cheerio";
import type { FieldRule, FieldValue } from "../crawls/types.ts";
import { normalizeUrl } from "./url.ts";

export interface ParsedPage {
  fields: Record<string, FieldValue>;
  /** Normalised, de-duplicated http(s) links, minus rel="nofollow". */
  links: string[];
  /** The page asked crawlers not to follow its links (meta robots nofollow/none). */
  nofollow: boolean;
}

const MAX_VALUES_PER_FIELD = 1000;
const URL_ATTRIBUTES = new Set(["href", "src"]);

export function parsePage(
  html: string,
  pageUrl: string,
  rules: FieldRule[],
): ParsedPage {
  const $ = load(html);
  const base =
    normalizeUrl($("base[href]").first().attr("href") ?? "", pageUrl) ??
    pageUrl;

  const fields: Record<string, FieldValue> = {};
  for (const rule of rules) fields[rule.name] = extractField($, rule, base);

  const robotsMeta = $("meta[name]")
    .filter((_, el) => $(el).attr("name")?.toLowerCase() === "robots")
    .map((_, el) => $(el).attr("content")?.toLowerCase() ?? "")
    .get()
    .join(",");
  const nofollow = /\b(nofollow|none)\b/.test(robotsMeta);

  const links = new Set<string>();
  $("a[href], area[href]").each((_, el) => {
    const rel = $(el).attr("rel")?.toLowerCase() ?? "";
    if (/\bnofollow\b/.test(rel)) return;
    const link = normalizeUrl($(el).attr("href") ?? "", base);
    if (link) links.add(link);
  });

  return { fields, links: [...links], nofollow };
}

function extractField(
  $: CheerioAPI,
  rule: FieldRule,
  base: string,
): FieldValue {
  let matches;
  try {
    matches = $(rule.selector).toArray();
  } catch {
    return null;
  }
  const valueOf = (el: (typeof matches)[number]): string | null => {
    if (!rule.attribute) return $(el).text().replace(/\s+/g, " ").trim();
    const value = $(el).attr(rule.attribute);
    if (value === undefined) return null;
    if (URL_ATTRIBUTES.has(rule.attribute.toLowerCase())) {
      return normalizeUrl(value, base) ?? value;
    }
    return value;
  };

  if (!rule.multiple) return matches.length > 0 ? valueOf(matches[0]) : null;
  return matches
    .slice(0, MAX_VALUES_PER_FIELD)
    .map(valueOf)
    .filter((value) => value !== null);
}

/** Returns an error message if cheerio can't parse the selector, otherwise null. */
export function checkSelector(selector: string): string | null {
  try {
    load("<html></html>")(selector);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
