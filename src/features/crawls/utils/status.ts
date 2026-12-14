import type { CrawlStatus, PageResult } from "../types";

export function isActive(status: CrawlStatus): boolean {
  return status === "queued" || status === "running";
}

/** The words the UI uses for each status. "Stop" is the action, "Stopped" the result. */
export const STATUS_LABEL: Record<CrawlStatus, string> = {
  queued: "Queued",
  running: "Running",
  completed: "Finished",
  cancelled: "Stopped",
  failed: "Failed",
};

/** What happened to one page, as the strata view and the filters group it. */
export type Outcome = "fetched" | "skipped" | "failed";

export const OUTCOMES: Outcome[] = ["fetched", "skipped", "failed"];

export const OUTCOME_LABEL: Record<Outcome, string> = {
  fetched: "Fetched",
  skipped: "Skipped by robots.txt",
  failed: "Failed",
};

/** Tailwind background class for each outcome's swatch. */
export const OUTCOME_FILL: Record<Outcome, string> = {
  fetched: "bg-signal",
  skipped: "bg-skip",
  failed: "bg-fail",
};

export function outcomeOf(result: PageResult): Outcome {
  if (result.error && /robots\.txt/i.test(result.error)) return "skipped";
  if (result.statusCode !== null && result.statusCode < 400) return "fetched";
  return "failed";
}
