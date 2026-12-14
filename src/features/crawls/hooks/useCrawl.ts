import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  cancelCrawl,
  errorMessage,
  getCrawl,
  getResults,
} from "../services/crawlsApi";
import type { Crawl, PageResult } from "../types";
import { isActive } from "../utils/status";

const POLL_MS = 1000;
const RETRY_MS = 3000;
const PAGE_SIZE = 1000;

/**
 * One crawl and all of its results, polled while it runs. Results are
 * append-only on the server, so each poll fetches only the new ones.
 *
 * Mount with `key={id}` so a different crawl starts from a clean state.
 */
export function useCrawl(id: string) {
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
        const latest = await getCrawl(id, signal);
        for (;;) {
          const page = await getResults(
            id,
            { offset: loaded, limit: PAGE_SIZE },
            signal,
          );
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
  }, [id]);

  /** Asks the server to stop; polling picks up the final status. */
  const stop = useCallback(async () => {
    setCrawl(await cancelCrawl(id));
  }, [id]);

  return { crawl, results, error, checkedAt, stop };
}
