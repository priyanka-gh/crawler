import { useMemo, useState } from "react";
import { inputClass } from "@/components/ui/inputClass";
import type { FieldValue, PageResult } from "../../types";
import { fieldText, isHttpUrl } from "../../utils/format";
import {
  OUTCOME_LABEL,
  OUTCOMES,
  outcomeOf,
  type Outcome,
} from "../../utils/status";

export interface ResultsTableProps {
  results: PageResult[];
  fieldNames: string[];
  /** Shown when there are no results at all. */
  emptyMessage: string;
}

const PAGE_SIZE = 50;
type Filter = "all" | Outcome;

export function ResultsTable({
  results,
  fieldNames,
  emptyMessage,
}: ResultsTableProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return results.filter((result) => {
      if (filter !== "all" && outcomeOf(result) !== filter) return false;
      if (!needle) return true;
      const haystack = [
        result.url,
        result.error ?? "",
        ...fieldNames.map((name) => fieldText(result.fields[name] ?? null)),
      ];
      return haystack.some((text) => text.toLowerCase().includes(needle));
    });
  }, [results, fieldNames, query, filter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const shown = filtered.slice(
    currentPage * PAGE_SIZE,
    (currentPage + 1) * PAGE_SIZE,
  );

  if (results.length === 0) {
    return (
      <p className="rounded-[10px] border border-dashed border-line px-4 py-8 text-center text-muted">
        {emptyMessage}
      </p>
    );
  }

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(0);
          }}
          placeholder="Search URLs and fields"
          aria-label="Search URLs and fields"
          className={`${inputClass} sm:max-w-xs`}
        />
        <div
          role="group"
          aria-label="Show pages"
          className="flex flex-wrap gap-1"
        >
          {(["all", ...OUTCOMES] as Filter[]).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={filter === option}
              onClick={() => {
                setFilter(option);
                setPage(0);
              }}
              className="rounded-md px-3 py-1.5 text-sm font-semibold text-muted hover:text-ink aria-pressed:bg-ink aria-pressed:text-white"
            >
              {option === "all" ? "All" : OUTCOME_LABEL[option]}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 overflow-x-auto rounded-[10px] border border-line bg-panel">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-muted">
            <tr>
              <th scope="col" className="px-4 py-2.5 font-semibold">
                Page
              </th>
              <th scope="col" className="px-4 py-2.5 font-semibold">
                Result
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                Depth
              </th>
              {fieldNames.map((name) => (
                <th
                  key={name}
                  scope="col"
                  className="px-4 py-2.5 font-semibold"
                >
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((result, index) => (
              <tr key={`${result.url}-${index}`} className="align-top">
                <td className="max-w-[22rem] px-4 py-2.5">
                  <PageLink url={result.url} />
                  {result.finalUrl && result.finalUrl !== result.url && (
                    <div className="mt-0.5 text-xs text-muted">
                      Redirected to <PageLink url={result.finalUrl} />
                    </div>
                  )}
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap">
                  <ResultCell result={result} />
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">
                  {result.depth}
                </td>
                {fieldNames.map((name) => (
                  <td key={name} className="max-w-[18rem] px-4 py-2.5">
                    <FieldCell value={result.fields[name] ?? null} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="px-4 py-8 text-center text-muted">
            No pages match. Clear the search or pick another filter.
          </p>
        )}
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 text-sm text-muted">
        <span className="tabular-nums" aria-live="polite">
          {filtered.length === 0
            ? "0 pages"
            : `${currentPage * PAGE_SIZE + 1}–${currentPage * PAGE_SIZE + shown.length} of ${filtered.length} pages`}
        </span>
        {pageCount > 1 && (
          <div className="flex gap-1">
            <button
              type="button"
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
              className="rounded-md px-3 py-1.5 font-semibold text-ink hover:bg-panel disabled:text-muted/50 disabled:hover:bg-transparent"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={currentPage >= pageCount - 1}
              onClick={() => setPage(currentPage + 1)}
              className="rounded-md px-3 py-1.5 font-semibold text-ink hover:bg-panel disabled:text-muted/50 disabled:hover:bg-transparent"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function PageLink({ url }: { url: string }) {
  const short = url.replace(/^https?:\/\/(www\.)?/, "");
  if (!isHttpUrl(url))
    return <span className="font-mono break-all">{short}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={url}
      className="font-mono break-all text-ink underline decoration-line underline-offset-2 hover:decoration-signal"
    >
      {short}
    </a>
  );
}

function ResultCell({ result }: { result: PageResult }) {
  const outcome = outcomeOf(result);
  if (outcome === "skipped") return <span className="text-muted">Skipped</span>;
  if (outcome === "failed") {
    return (
      <span className="text-fail" title={result.error ?? undefined}>
        {result.statusCode ?? result.error ?? "Failed"}
      </span>
    );
  }
  return (
    <span title={result.error ?? result.contentType ?? undefined}>
      {result.statusCode}
      {result.error && <span className="ml-1.5 text-skip">truncated</span>}
    </span>
  );
}

function FieldCell({ value }: { value: FieldValue }) {
  if (value === null || (Array.isArray(value) && value.length === 0)) {
    return (
      <span className="text-muted/60" aria-label="No value">
        –
      </span>
    );
  }
  const text = fieldText(value);
  return (
    <div title={text} className="line-clamp-3 break-words">
      {Array.isArray(value) && value.length > 1 && (
        <span className="mr-1.5 rounded bg-ground px-1.5 text-xs font-semibold text-muted tabular-nums">
          {value.length}
        </span>
      )}
      {text}
    </div>
  );
}
