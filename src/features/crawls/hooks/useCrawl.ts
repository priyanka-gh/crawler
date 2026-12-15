import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  cancelCrawl,
  errorMessage,
  getCrawl,
  getResults,
  getSharedCrawl,
  getSharedResults,
  shareCrawl,
  unshareCrawl,
} from "../services/crawlsApi";
import type { Crawl, PageResult } from "../types";
import { isActive } from "../utils/status";

const POLL_MS = 1000;
const RETRY_MS = 3000;
const PAGE_SIZE = 1000;

/**
 * Which crawl to load: one of the signed-in person's own, by id, or a shared
 * one, by its share link's id (read-only, no sign-in needed).
 */
export type CrawlSource = { own: string } | { shared: string };

/**
 * One crawl and all of its results, polled while it runs. Results are
 * append-only on the server, so each poll fetches only the new ones.
 *
 * Mount with `key` set to the id so a different crawl starts from a clean state.
 */
export function useCrawl(source: CrawlSource) {
  const own = "own" in source ? source.own : null;
  const shared = "shared" in source ? source.shared : null;
  const [crawl, setCrawl] = useState<Crawl | null>(null);
  const [results, setResults] = useState<PageResult[]>([]);
  const [error, setError] = useState<{
    message: string;
    notFound: boolean;
  } | null>(null);
  /** When the crawl was last checked; used as "now" for elapsed times. */
  const [checkedAt, setCheckedAt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let loaded = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      try {
        // Read the crawl before its results: once it reports finished, every
        // result has been stored, so this round picks up the last of them.
        const latest =
          own !== null
            ? await getCrawl(own, signal)
            : await getSharedCrawl(shared!, signal);
        for (;;) {
          const paging = { offset: loaded, limit: PAGE_SIZE };
          const page =
            own !== null
              ? await getResults(own, paging, signal)
              : await getSharedResults(shared!, paging, signal);
          if (page.items.length > 0) {
            loaded += page.items.length;
            setResults((previous) => previous.concat(page.items));
          }
          if (page.items.length === 0 || loaded >= page.total) break;
        }
        setCrawl(latest);
        setCheckedAt(Date.now());
        setError(null);
        if (isActive(latest.status)) timer = setTimeout(poll, POLL_MS);
      } catch (caught) {
        if (signal.aborted) return;
        const notFound = caught instanceof ApiError && caught.status === 404;
        setError({ message: errorMessage(caught), notFound });
        if (!notFound) timer = setTimeout(poll, RETRY_MS);
      }
    };
    void poll();

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [own, shared]);

  /** Asks the server to stop; polling picks up the final status. */
  const stop = useCallback(async () => {
    if (own !== null) setCrawl(await cancelCrawl(own));
  }, [own]);

  /** Turns the public link on (true) or off (false). */
  const setShared = useCallback(
    async (on: boolean) => {
      if (own === null) return;
      setCrawl(await (on ? shareCrawl(own) : unshareCrawl(own)));
    },
    [own],
  );

  return { crawl, results, error, checkedAt, stop, setShared };
}
