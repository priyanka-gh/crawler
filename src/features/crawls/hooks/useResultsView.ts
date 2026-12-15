import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import {
  DEFAULT_VIEW,
  type ResultsViewOptions,
  type SearchScope,
  type SortKey,
} from "../utils/resultsView";
import { OUTCOMES, type Outcome } from "../utils/status";

/** The address bar names for each option, kept short for shareable links. */
const PARAM = {
  query: "q",
  scope: "in",
  outcome: "show",
  depth: "depth",
  sort: "sort",
  direction: "dir",
} as const satisfies Record<keyof ResultsViewOptions, string>;

function readOptions(
  params: URLSearchParams,
  fieldNames: string[],
): ResultsViewOptions {
  const isField = (value: string) =>
    value.startsWith("field:") && fieldNames.includes(value.slice(6));

  const scope = params.get(PARAM.scope) ?? "";
  const outcome = params.get(PARAM.outcome) ?? "";
  const depth = Number(params.get(PARAM.depth) ?? "");
  const sort = params.get(PARAM.sort) ?? "";

  return {
    query: params.get(PARAM.query) ?? DEFAULT_VIEW.query,
    scope:
      scope === "url" || isField(scope)
        ? (scope as SearchScope)
        : DEFAULT_VIEW.scope,
    outcome: OUTCOMES.includes(outcome as Outcome)
      ? (outcome as Outcome)
      : DEFAULT_VIEW.outcome,
    depth:
      params.has(PARAM.depth) && Number.isInteger(depth) && depth >= 0
        ? depth
        : DEFAULT_VIEW.depth,
    sort:
      ["url", "result", "depth"].includes(sort) || isField(sort)
        ? (sort as SortKey)
        : DEFAULT_VIEW.sort,
    direction: params.get(PARAM.direction) === "desc" ? "desc" : "asc",
  };
}

/**
 * How the results table is searched, filtered and sorted, kept in the page
 * address so a reload or a shared link shows the same view.
 */
export function useResultsView(fieldNames: string[]) {
  const [params, setParams] = useSearchParams();
  const options = useMemo(
    () => readOptions(params, fieldNames),
    [params, fieldNames],
  );

  const update = useCallback(
    (changes: Partial<ResultsViewOptions>) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(changes) as [
            keyof ResultsViewOptions,
            ResultsViewOptions[keyof ResultsViewOptions],
          ][]) {
            if (value === DEFAULT_VIEW[key] || value === "") {
              next.delete(PARAM[key]);
            } else {
              next.set(PARAM[key], String(value));
            }
          }
          return next;
        },
        // Typing in the search box shouldn't fill the back button's history.
        { replace: true },
      );
    },
    [setParams],
  );

  /** Clears search and filters, keeping the sort. */
  const clearFilters = useCallback(
    () =>
      update({
        query: DEFAULT_VIEW.query,
        scope: DEFAULT_VIEW.scope,
        outcome: DEFAULT_VIEW.outcome,
        depth: DEFAULT_VIEW.depth,
      }),
    [update],
  );

  return { options, update, clearFilters };
}
