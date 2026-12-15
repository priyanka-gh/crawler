import type { PageResult } from "../types";
import { fieldText } from "./format";
import { outcomeOf, type Outcome } from "./status";

/** Crawl order, a built-in column, or one of the crawl's fields by name. */
export type SortKey = "order" | "url" | "result" | "depth" | `field:${string}`;
export type SortDirection = "asc" | "desc";

/** Where a search looks: everywhere, the page URL, or one field by name. */
export type SearchScope = "all" | "url" | `field:${string}`;

export interface ResultsViewOptions {
  query: string;
  scope: SearchScope;
  outcome: "all" | Outcome;
  depth: "all" | number;
  sort: SortKey;
  direction: SortDirection;
}

export const DEFAULT_VIEW: ResultsViewOptions = {
  query: "",
  scope: "all",
  outcome: "all",
  depth: "all",
  sort: "order",
  direction: "asc",
};

export interface SearchTerms {
  /** Every one of these must appear (lowercase). */
  include: string[];
  /** None of these may appear (lowercase). */
  exclude: string[];
}

/**
 * Splits a search into terms: words match anywhere in any order, "quoted
 * phrases" match as written, and a leading minus excludes (-word, -"a phrase").
 */
export function parseSearch(query: string): SearchTerms {
  const include: string[] = [];
  const exclude: string[] = [];
  const pattern = /(-?)(?:"([^"]*)"?|(\S+))/g;
  for (const match of query.matchAll(pattern)) {
    const [, minus, phrase, word] = match;
    const term = (phrase ?? word ?? "").trim().toLowerCase();
    if (term) (minus ? exclude : include).push(term);
  }
  return { include, exclude };
}

/** The text a search scope looks at for one result. */
function searchableText(
  result: PageResult,
  scope: SearchScope,
  fieldNames: string[],
): string {
  if (scope === "url") {
    return [result.url, result.finalUrl ?? ""].join("\n").toLowerCase();
  }
  if (scope.startsWith("field:")) {
    return fieldText(result.fields[scope.slice(6)] ?? null).toLowerCase();
  }
  return [
    result.url,
    result.finalUrl ?? "",
    result.statusCode === null ? "" : String(result.statusCode),
    result.error ?? "",
    ...fieldNames.map((name) => fieldText(result.fields[name] ?? null)),
  ]
    .join("\n")
    .toLowerCase();
}

export function matchesSearch(
  result: PageResult,
  terms: SearchTerms,
  scope: SearchScope,
  fieldNames: string[],
): boolean {
  if (terms.include.length === 0 && terms.exclude.length === 0) return true;
  const text = searchableText(result, scope, fieldNames);
  return (
    terms.include.every((term) => text.includes(term)) &&
    !terms.exclude.some((term) => text.includes(term))
  );
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

/** A comparable value for a sort key; null sorts last in both directions. */
function sortValue(result: PageResult, key: SortKey): string | number | null {
  switch (key) {
    case "order":
      return null;
    case "url":
      return result.url.replace(/^https?:\/\/(www\.)?/i, "");
    case "depth":
      return result.depth;
    case "result": {
      // Status codes in order, then pages with no code (skipped, network errors).
      if (result.statusCode !== null) return result.statusCode;
      return outcomeOf(result) === "skipped" ? 1000 : 1001;
    }
    default: {
      const text = fieldText(result.fields[key.slice(6)] ?? null).trim();
      return text === "" ? null : text;
    }
  }
}

function compareValues(
  a: string | number | null,
  b: string | number | null,
): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return collator.compare(String(a), String(b));
}

/** A sorted copy. Ties keep crawl order; empty values go last either way. */
export function sortResults(
  results: PageResult[],
  key: SortKey,
  direction: SortDirection,
): PageResult[] {
  if (key === "order") {
    return direction === "asc" ? [...results] : [...results].reverse();
  }
  const sign = direction === "asc" ? 1 : -1;
  return results
    .map((result, index) => ({ result, index, value: sortValue(result, key) }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) {
        if (a.value === b.value) return a.index - b.index;
        return a.value === null ? 1 : -1;
      }
      return sign * compareValues(a.value, b.value) || a.index - b.index;
    })
    .map((entry) => entry.result);
}

/** The results to show: filtered by outcome, depth and search, then sorted. */
export function viewResults(
  results: PageResult[],
  fieldNames: string[],
  options: ResultsViewOptions,
): PageResult[] {
  const terms = parseSearch(options.query);
  const filtered = results.filter(
    (result) =>
      (options.outcome === "all" || outcomeOf(result) === options.outcome) &&
      (options.depth === "all" || result.depth === options.depth) &&
      matchesSearch(result, terms, options.scope, fieldNames),
  );
  return sortResults(filtered, options.sort, options.direction);
}

/** Whether the view hides any results (sorting alone doesn't). */
export function isFiltered(options: ResultsViewOptions): boolean {
  const terms = parseSearch(options.query);
  return (
    terms.include.length > 0 ||
    terms.exclude.length > 0 ||
    options.outcome !== "all" ||
    options.depth !== "all"
  );
}

/**
 * Splits text into plain and matching parts so search terms can be
 * highlighted. Matching ignores case; overlapping terms merge.
 */
export function highlightParts(
  text: string,
  terms: string[],
): { text: string; match: boolean }[] {
  const lower = text.toLowerCase();
  // Rare characters change length when lowercased; skip highlighting then.
  if (lower.length !== text.length) return [{ text, match: false }];
  const marked = new Array<boolean>(text.length).fill(false);
  for (const term of terms) {
    if (!term) continue;
    for (
      let at = lower.indexOf(term);
      at !== -1;
      at = lower.indexOf(term, at + 1)
    ) {
      for (let i = at; i < at + term.length; i++) {
        marked[i] = true;
      }
    }
  }
  const parts: { text: string; match: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1];
    if (last && last.match === marked[i]) last.text += text[i];
    else parts.push({ text: text[i], match: marked[i] });
  }
  return parts;
}
