import { useMemo } from "react";
import type { PageResult } from "../../types";
import {
  OUTCOME_FILL,
  OUTCOME_LABEL,
  OUTCOMES,
  outcomeOf,
  type Outcome,
} from "../../utils/status";

export interface DepthStrataProps {
  results: PageResult[];
  maxDepth: number;
  /** Animate blocks as they arrive; off for a finished crawl. */
  live: boolean;
}

/** Beyond this many pages in one depth, the rest are summarised as a count. */
const MAX_BLOCKS_PER_ROW = 600;

/**
 * One row per link depth, one block per page, coloured by what happened to it.
 * Shows at a glance how wide the crawl spread at each level and where it failed.
 */
export function DepthStrata({ results, maxDepth, live }: DepthStrataProps) {
  const { rows, totals } = useMemo(() => {
    const rows = Array.from({ length: maxDepth + 1 }, () => [] as PageResult[]);
    const totals: Record<Outcome, number> = {
      fetched: 0,
      skipped: 0,
      failed: 0,
    };
    for (const result of results) {
      rows[Math.min(result.depth, maxDepth)].push(result);
      totals[outcomeOf(result)]++;
    }
    return { rows, totals };
  }, [results, maxDepth]);

  return (
    <div>
      <ol className="space-y-px overflow-hidden rounded-[10px] border border-line bg-line">
        {rows.map((pages, depth) => (
          <li
            key={depth}
            className="grid grid-cols-[4.5rem_1fr] items-start gap-3 bg-panel px-3 py-3 sm:grid-cols-[5.5rem_1fr_5rem] sm:px-4"
          >
            <span className="pt-px text-sm font-semibold text-muted">
              Depth {depth}
            </span>
            <div
              className="flex min-h-3.5 flex-wrap gap-1 pt-0.5"
              aria-hidden="true"
            >
              {pages.slice(0, MAX_BLOCKS_PER_ROW).map((page, index) => (
                <span
                  key={index}
                  title={describe(page)}
                  className={`size-3.5 rounded-[3px] ${OUTCOME_FILL[outcomeOf(page)]} ${live ? "block-arrive" : ""}`}
                />
              ))}
              {pages.length > MAX_BLOCKS_PER_ROW && (
                <span className="ml-1 text-xs leading-3.5 text-muted">
                  +{pages.length - MAX_BLOCKS_PER_ROW}
                </span>
              )}
            </div>
            <span className="col-start-2 text-sm text-muted tabular-nums sm:col-start-3 sm:text-right">
              <span className="sr-only">Depth {depth}: </span>
              {pages.length} {pages.length === 1 ? "page" : "pages"}
            </span>
          </li>
        ))}
      </ol>

      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {OUTCOMES.map((outcome) => (
          <li key={outcome} className="flex items-center gap-2">
            <span
              className={`size-3 rounded-[3px] ${OUTCOME_FILL[outcome]}`}
              aria-hidden="true"
            />
            {OUTCOME_LABEL[outcome]}
            <span className="font-semibold tabular-nums">
              {totals[outcome]}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function describe(page: PageResult): string {
  const what = page.error ?? `HTTP ${page.statusCode}`;
  return `${page.url}\n${what}`;
}
