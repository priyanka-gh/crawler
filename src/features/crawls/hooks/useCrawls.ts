import { useEffect, useState } from "react";
import { errorMessage, listCrawls } from "../services/crawlsApi";
import type { Crawl } from "../types";
import { isActive } from "../utils/status";

const ACTIVE_POLL_MS = 1500;
const IDLE_POLL_MS = 5000;

/** All crawls, newest first, refreshed often while any is running. */
export function useCrawls() {
  const [crawls, setCrawls] = useState<Crawl[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** When the list was last loaded; used as "now" for relative times. */
  const [loadedAt, setLoadedAt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      try {
        const items = await listCrawls(controller.signal);
        setCrawls(items);
        setLoadedAt(Date.now());
        setError(null);
        timer = setTimeout(
          load,
          items.some((crawl) => isActive(crawl.status))
            ? ACTIVE_POLL_MS
            : IDLE_POLL_MS,
        );
      } catch (caught) {
        if (controller.signal.aborted) return;
        setError(errorMessage(caught));
        timer = setTimeout(load, IDLE_POLL_MS);
      }
    };
    void load();

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  return { crawls, error, loadedAt };
}
