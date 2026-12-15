import { setTimeout as sleep } from "node:timers/promises";
import type { CrawlerConfig } from "../config.ts";
import type { CrawlSettings, PageResult } from "../crawls/types.ts";
import { describeError } from "./errors.ts";
import { parsePage } from "./extract.ts";
import { fetchPage, isHtml } from "./fetchPage.ts";
import { RobotsCache } from "./robots.ts";
import { normalizeUrl, siteKey } from "./url.ts";

interface QueueItem {
  url: string;
  depth: number;
}

export interface EngineContext {
  config: CrawlerConfig;
  /** Called once per page, in completion order. */
  /** Called once per page; awaited, and a failure stops the crawl. */
  onResult: (result: PageResult) => void | Promise<void>;
}

/**
 * Crawls breadth-first from the start URLs until the frontier is empty,
 * `maxPages` results have been recorded, or `signal` is aborted.
 *
 * - Every URL is normalised and fetched at most once.
 * - Links are followed up to `maxDepth`, only to the start URLs' sites when
 *   `sameDomain` is set, and only when robots.txt allows them.
 * - At most `concurrency` requests run at once, and requests to one host are
 *   at least `delayMs` (or the robots.txt Crawl-delay) apart.
 */
export async function runCrawl(
  settings: CrawlSettings,
  { config, onResult }: EngineContext,
  signal: AbortSignal,
): Promise<void> {
  const robots = new RobotsCache(config);
  const pacer = new HostPacer(settings.delayMs);
  const allowedSites = new Set(
    settings.startUrls.map((url) => siteKey(new URL(url).hostname)),
  );
  const seen = new Set<string>();
  const queue: QueueItem[] = [];

  const enqueue = (url: string, depth: number) => {
    if (seen.has(url)) return;
    seen.add(url);
    queue.push({ url, depth });
  };

  const isInScope = (url: URL) =>
    !settings.sameDomain || allowedSites.has(siteKey(url.hostname));

  const followLink = async (link: string, depth: number) => {
    if (seen.has(link)) return;
    const url = new URL(link);
    if (!isInScope(url)) return;
    const rules = await robots.get(url, signal);
    if (rules.isAllowed(url)) enqueue(link, depth);
  };

  /** Fetches one page into `result`, queueing its links. Throws on fetch failure. */
  const visit = async (result: PageResult) => {
    const { url, depth } = result;
    const target = new URL(url);
    const rules = await robots.get(target, signal);
    if (!rules.isAllowed(target)) {
      result.error = rules.unavailableReason ?? "Disallowed by robots.txt";
      return;
    }
    await pacer.wait(target.host, rules.crawlDelayMs, signal);

    const page = await fetchPage(url, { ...config, signal });
    result.fetchedAt = new Date().toISOString();
    result.finalUrl = page.finalUrl;
    result.statusCode = page.status;
    result.contentType = page.contentType;
    if (page.status >= 400) result.error = `HTTP ${page.status}`;

    // A redirect may land on a page that's already queued or crawled.
    const landedOn = normalizeUrl(page.finalUrl);
    const isDuplicate =
      landedOn !== null && landedOn !== url && seen.has(landedOn);
    if (landedOn) seen.add(landedOn);

    if (page.body === null || !isHtml(page.contentType) || page.status >= 400) {
      return;
    }
    const parsed = parsePage(page.body, page.finalUrl, settings.fields);
    result.fields = parsed.fields;
    if (page.truncated) result.error = "Page truncated at the size limit";

    const canFollow =
      depth < settings.maxDepth &&
      !parsed.nofollow &&
      !isDuplicate &&
      isInScope(new URL(page.finalUrl));
    if (canFollow) {
      for (const link of parsed.links) await followLink(link, depth + 1);
    }
  };

  const crawlPage = async ({ url, depth }: QueueItem) => {
    const result: PageResult = {
      url,
      finalUrl: null,
      depth,
      statusCode: null,
      contentType: null,
      fetchedAt: new Date().toISOString(),
      fields: {},
      error: null,
    };
    try {
      await visit(result);
    } catch (error) {
      if (signal.aborted) return; // cancelled mid-page: record nothing
      result.error = describeError(error);
    }
    await onResult(result);
  };

  for (const url of settings.startUrls) enqueue(url, 0);

  let started = 0;
  let active = 0;
  let fatal: { error: unknown } | null = null;
  await new Promise<void>((resolve) => {
    const pump = () => {
      while (
        !signal.aborted &&
        !fatal &&
        active < settings.concurrency &&
        started < settings.maxPages &&
        queue.length > 0
      ) {
        const item = queue.shift()!;
        started++;
        active++;
        crawlPage(item)
          .catch((error: unknown) => {
            fatal ??= { error }; // onResult failed, e.g. storage is broken
          })
          .finally(() => {
            active--;
            pump();
          });
      }
      if (active === 0) resolve();
    };
    pump();
  });
  if (fatal) throw (fatal as { error: unknown }).error;
}

/** Spaces out requests to the same host. */
class HostPacer {
  private readonly nextSlot = new Map<string, number>();
  private readonly delayMs: number;

  constructor(delayMs: number) {
    this.delayMs = delayMs;
  }

  async wait(host: string, minDelayMs: number, signal: AbortSignal) {
    const now = Date.now();
    const slot = Math.max(now, this.nextSlot.get(host) ?? 0);
    this.nextSlot.set(host, slot + Math.max(this.delayMs, minDelayMs));
    if (slot > now) await sleep(slot - now, undefined, { signal });
  }
}
