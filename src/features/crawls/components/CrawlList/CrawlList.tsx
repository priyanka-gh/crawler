import { Link } from "react-router";
import { useCrawls } from "../../hooks/useCrawls";
import { crawlTitle, timeAgo } from "../../utils/format";
import { StatusBadge } from "../StatusBadge/StatusBadge";

export function CrawlList() {
  const { crawls, error, loadedAt } = useCrawls();

  return (
    <section aria-labelledby="recent-crawls">
      <h2 id="recent-crawls" className="text-xl font-bold tracking-tight">
        Recent crawls
      </h2>

      {error && (
        <p role="alert" className="mt-3 text-sm text-fail">
          {error}
        </p>
      )}
      {!crawls && !error && (
        <p className="mt-3 text-sm text-muted">Loading crawls…</p>
      )}
      {crawls?.length === 0 && (
        <p className="mt-3 text-sm text-muted">
          No crawls yet. Start one with the form, and it will show up here.
        </p>
      )}

      {crawls && crawls.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {crawls.map((crawl) => (
            <li key={crawl.id}>
              <Link
                to={`/crawls/${crawl.id}`}
                className="-mx-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-md px-2 py-3 hover:bg-panel"
              >
                <span className="truncate font-semibold">
                  {crawlTitle(crawl.settings.startUrls)}
                </span>
                <StatusBadge status={crawl.status} />
                <span className="text-sm text-muted tabular-nums">
                  {crawl.pagesCrawled}{" "}
                  {crawl.pagesCrawled === 1 ? "page" : "pages"}, depth{" "}
                  {crawl.settings.maxDepth}
                </span>
                <span className="text-right text-sm text-muted">
                  {timeAgo(crawl.createdAt, loadedAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
