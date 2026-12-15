import type { CrawlRequest, CrawlSettings } from "../types";
import { crawlTitle } from "./format";

/** The request that starts a new crawl with the same settings. */
export function rerunRequest(settings: CrawlSettings): CrawlRequest {
  return {
    startUrls: settings.startUrls,
    maxDepth: settings.maxDepth,
    maxPages: settings.maxPages,
    sameDomain: settings.sameDomain,
    concurrency: settings.concurrency,
    delayMs: settings.delayMs,
    fields: settings.fields.map((field) => ({ ...field })),
  };
}

/** Settings handed to the new-crawl form through navigation state. */
export interface CopiedSettings {
  settings: CrawlSettings;
  /** What they were copied from, e.g. "example.com". */
  from: string;
}

/** Navigation state that opens the new-crawl form filled in from a crawl. */
export function copyToForm(settings: CrawlSettings): {
  copyFrom: CopiedSettings;
} {
  return {
    copyFrom: { settings, from: crawlTitle(settings.startUrls) },
  };
}

/** Reads copied settings from navigation state, ignoring anything else. */
export function readCopied(state: unknown): CopiedSettings | null {
  const copied = (state as { copyFrom?: CopiedSettings } | null)?.copyFrom;
  if (!copied || !Array.isArray(copied.settings?.startUrls)) return null;
  return copied;
}
