import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { Button } from "@/components/ui/Button/Button";
import { useCrawl, type CrawlSource } from "../../hooks/useCrawl";
import { useResultsView } from "../../hooks/useResultsView";
import { errorMessage } from "../../services/crawlsApi";
import type { Crawl } from "../../types";
import { downloadFile, toCsv, toJson } from "../../utils/exportResults";
import { crawlTitle, duration, hostOf } from "../../utils/format";
import { isFiltered, viewResults } from "../../utils/resultsView";
import { isActive } from "../../utils/status";
import { DepthStrata } from "../DepthStrata/DepthStrata";
import { ResultsTable } from "../ResultsTable/ResultsTable";
import { RerunActions } from "../RerunActions/RerunActions";
import { SharePanel } from "../SharePanel/SharePanel";
import { StatusBadge } from "../StatusBadge/StatusBadge";

/** One of the signed-in person's crawls, with Stop and Share. */
export function CrawlDetailPage() {
  const { id = "" } = useParams();
  return <CrawlDetail key={id} source={{ own: id }} />;
}

/** A crawl someone shared: read-only, no sign-in needed. */
export function SharedCrawlPage() {
  const { shareId = "" } = useParams();
  return <CrawlDetail key={shareId} source={{ shared: shareId }} />;
}

function CrawlDetail({ source }: { source: CrawlSource }) {
  const { crawl, results, error, checkedAt, stop, setShared } =
    useCrawl(source);
  const readOnly = "shared" in source;
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState<string | null>(null);

  // Polling replaces the crawl object, so key the field list on its names.
  const fieldKey = crawl?.settings.fields.map((field) => field.name).join("\n");
  const fieldNames = useMemo(
    () => (fieldKey ? fieldKey.split("\n") : []),
    [fieldKey],
  );
  const view = useResultsView(fieldNames);
  const rows = useMemo(
    () => viewResults(results, fieldNames, view.options),
    [results, fieldNames, view.options],
  );
  const filtered = isFiltered(view.options);

  if (error?.notFound) {
    return (
      <div className="max-w-xl">
        <BackLink readOnly={readOnly} />
        <h1 className="mt-4 text-[1.75rem] font-bold tracking-tight">
          {readOnly ? "This link isn't shared" : "Crawl not found"}
        </h1>
        <p className="mt-2 text-muted">
          {readOnly
            ? "The person who shared this crawl may have stopped sharing it, or the link is incomplete. Ask them for a new link."
            : "You can only open crawls started in this browser. To show a crawl to someone else, open it here and use Share."}
        </p>
      </div>
    );
  }

  if (!crawl) {
    return (
      <div>
        <BackLink readOnly={readOnly} />
        <p
          role={error ? "alert" : undefined}
          className={`mt-6 ${error ? "text-fail" : "text-muted"}`}
        >
          {error ? error.message : "Loading crawl…"}
        </p>
      </div>
    );
  }

  const active = isActive(crawl.status);

  const onStop = async () => {
    setStopping(true);
    setStopError(null);
    try {
      await stop();
    } catch (caught) {
      setStopError(errorMessage(caught));
      setStopping(false);
    }
  };

  // With a search or filter on, export what's shown, in the order shown.
  const exported = filtered ? rows : results;
  const exportAs = (format: "csv" | "json") => {
    const name = `crawl-${hostOf(crawl.settings.startUrls[0] ?? "")}-${crawl.createdAt.slice(0, 10)}${filtered ? "-filtered" : ""}`;
    if (format === "csv") {
      downloadFile(
        `${name}.csv`,
        toCsv(exported, fieldNames),
        "text/csv;charset=utf-8",
      );
    } else {
      downloadFile(`${name}.json`, toJson(exported), "application/json");
    }
  };

  return (
    <div>
      <BackLink readOnly={readOnly} />

      <header className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[2rem] leading-tight font-bold tracking-tight break-words sm:text-[2.5rem]">
            {crawlTitle(crawl.settings.startUrls)}
          </h1>
          <ul className="mt-1 space-y-0.5 font-mono text-sm text-muted">
            {crawl.settings.startUrls.map((url) => (
              <li key={url} className="break-all">
                {url}
              </li>
            ))}
          </ul>
        </div>
        {active && !readOnly && (
          <Button
            variant="danger"
            onClick={onStop}
            disabled={stopping}
            className="shrink-0"
          >
            {stopping ? "Stopping…" : "Stop crawl"}
          </Button>
        )}
        {(!active || readOnly) && (
          <RerunActions settings={crawl.settings} readOnly={readOnly} />
        )}
      </header>

      <div
        className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2"
        aria-live="polite"
      >
        <StatusBadge status={crawl.status} />
        <span className="text-sm tabular-nums">
          <strong className="font-semibold">{crawl.pagesCrawled}</strong>
          <span className="text-muted">
            {" "}
            of up to {crawl.settings.maxPages} pages
          </span>
        </span>
        <TimeSpent crawl={crawl} now={checkedAt} />
      </div>
      {crawl.error && crawl.status === "failed" && (
        <p role="alert" className="mt-3 text-sm text-fail">
          {crawl.error}
        </p>
      )}
      {stopError && (
        <p role="alert" className="mt-3 text-sm text-fail">
          {stopError}
        </p>
      )}
      {error && <p className="mt-3 text-sm text-fail">{error.message}</p>}

      {!readOnly && (
        <div className="mt-6">
          <SharePanel shareId={crawl.shareId} onChange={setShared} />
        </div>
      )}

      <section aria-labelledby="by-depth" className="mt-10">
        <h2 id="by-depth" className="text-xl font-bold tracking-tight">
          Pages by link depth
        </h2>
        <p className="mt-0.5 mb-4 text-sm text-muted">
          Each block is one page. Depth 0 is the start URLs; each row below is
          one more click away.
        </p>
        <DepthStrata
          results={results}
          maxDepth={crawl.settings.maxDepth}
          live={active}
        />
      </section>

      <section aria-labelledby="results" className="mt-12">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <h2 id="results" className="text-xl font-bold tracking-tight">
            Results
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {filtered && results.length > 0 && (
              <span className="text-sm text-muted" aria-live="polite">
                Exports the {exported.length} matching{" "}
                {exported.length === 1 ? "page" : "pages"}
              </span>
            )}
            <Button
              onClick={() => exportAs("csv")}
              disabled={exported.length === 0}
            >
              Export CSV
            </Button>
            <Button
              onClick={() => exportAs("json")}
              disabled={exported.length === 0}
            >
              Export JSON
            </Button>
          </div>
        </div>
        <ResultsTable
          results={results}
          rows={rows}
          fieldNames={fieldNames}
          options={view.options}
          onChange={view.update}
          onClearFilters={view.clearFilters}
          emptyMessage={
            active
              ? "Waiting for the first page…"
              : "This crawl didn't record any pages."
          }
        />
      </section>
    </div>
  );
}

function TimeSpent({ crawl, now }: { crawl: Crawl; now: number }) {
  if (!crawl.startedAt) return null;
  if (crawl.finishedAt) {
    return (
      <span className="text-sm text-muted">
        Took {duration(crawl.startedAt, Date.parse(crawl.finishedAt))}
      </span>
    );
  }
  return (
    <span className="text-sm text-muted">
      Running for {duration(crawl.startedAt, now)}
    </span>
  );
}

function BackLink({ readOnly }: { readOnly: boolean }) {
  if (readOnly) {
    return (
      <p className="text-sm text-muted">
        A shared crawl, read-only.{" "}
        <Link
          to="/"
          className="rounded-sm font-semibold text-signal hover:underline"
        >
          Start your own crawl
        </Link>
      </p>
    );
  }
  return (
    <Link
      to="/"
      className="rounded-sm text-sm font-semibold text-signal hover:underline"
    >
      All crawls
    </Link>
  );
}
