import { useMemo, useState, type ReactNode } from "react";
import { inputClass } from "@/components/ui/inputClass";
import { Select } from "@/components/ui/Select/Select";
import type { FieldValue, PageResult } from "../../types";
import { fieldText, isHttpUrl } from "../../utils/format";
import {
  highlightParts,
  isFiltered,
  parseSearch,
  type ResultsViewOptions,
  type SearchScope,
  type SortKey,
} from "../../utils/resultsView";
import {
  OUTCOME_LABEL,
  OUTCOMES,
  outcomeOf,
  type Outcome,
} from "../../utils/status";

export interface ResultsTableProps {
  /** Every result of the crawl. */
  results: PageResult[];
  /** The results after search, filters and sorting, in display order. */
  rows: PageResult[];
  fieldNames: string[];
  options: ResultsViewOptions;
  onChange: (changes: Partial<ResultsViewOptions>) => void;
  onClearFilters: () => void;
  /** Shown when there are no results at all. */
  emptyMessage: string;
}

const PAGE_SIZE = 50;

export function ResultsTable({
  results,
  rows,
  fieldNames,
  options,
  onChange,
  onClearFilters,
  emptyMessage,
}: ResultsTableProps) {
  const [page, setPage] = useState(0);
  const change = (changes: Partial<ResultsViewOptions>) => {
    onChange(changes);
    setPage(0);
  };

  const depths = useMemo(
    () =>
      [...new Set(results.map((result) => result.depth))].sort((a, b) => a - b),
    [results],
  );
  const highlight = useMemo(
    () => parseSearch(options.query).include,
    [options.query],
  );
  const filtered = isFiltered(options);

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const shown = rows.slice(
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

  /** Highlights search matches when the search looks at this column. */
  const marked = (text: string, scope: SearchScope) =>
    options.scope === "all" || options.scope === scope ? (
      <Highlighted text={text} terms={highlight} />
    ) : (
      text
    );

  const sortBy = (key: SortKey) => {
    // Ascending, then descending, then back to crawl order.
    if (options.sort !== key) change({ sort: key, direction: "asc" });
    else if (options.direction === "asc") change({ direction: "desc" });
    else change({ sort: "order", direction: "asc" });
  };

  return (
    <div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1 sm:max-w-md">
          <label
            htmlFor="results-search"
            className="block text-sm font-semibold"
          >
            Search
          </label>
          <input
            id="results-search"
            type="search"
            value={options.query}
            onChange={(event) => change({ query: event.target.value })}
            placeholder={'e.g. blog -docs "exact phrase"'}
            aria-describedby="results-search-hint"
            className={`${inputClass} mt-1`}
          />
        </div>
        <div>
          <label
            htmlFor="results-scope"
            className="block text-sm font-semibold"
          >
            Search in
          </label>
          <Select
            id="results-scope"
            value={options.scope}
            onChange={(event) =>
              change({ scope: event.target.value as SearchScope })
            }
            className="mt-1 sm:w-48"
          >
            <option value="all">Everything</option>
            <option value="url">Page URL</option>
            {fieldNames.map((name) => (
              <option key={name} value={`field:${name}`}>
                {name}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <p id="results-search-hint" className="mt-1.5 text-sm text-muted">
        Words match in any order. Put a phrase in quotes, and a minus before a
        word to leave out pages that have it.
      </p>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div
          role="group"
          aria-label="Show pages"
          className="flex flex-wrap gap-1"
        >
          {(["all", ...OUTCOMES] as ("all" | Outcome)[]).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={options.outcome === option}
              onClick={() => change({ outcome: option })}
              className="rounded-md px-3 py-1.5 text-sm font-semibold text-muted hover:text-ink aria-pressed:bg-ink aria-pressed:text-white"
            >
              {option === "all" ? "All" : OUTCOME_LABEL[option]}
            </button>
          ))}
        </div>
        {depths.length > 1 && (
          <div className="flex items-center gap-2 text-sm">
            <label htmlFor="results-depth" className="font-semibold">
              Depth
            </label>
            <Select
              id="results-depth"
              value={options.depth === "all" ? "all" : String(options.depth)}
              onChange={(event) =>
                change({
                  depth:
                    event.target.value === "all"
                      ? "all"
                      : Number(event.target.value),
                })
              }
              className="w-24"
            >
              <option value="all">All</option>
              {depths.map((depth) => (
                <option key={depth} value={depth}>
                  {depth}
                </option>
              ))}
            </Select>
          </div>
        )}
        {filtered && (
          <button
            type="button"
            onClick={() => {
              onClearFilters();
              setPage(0);
            }}
            className="rounded-md px-2 py-1.5 text-sm font-semibold text-signal hover:bg-panel sm:ml-auto"
          >
            Clear search and filters
          </button>
        )}
      </div>

      <div className="mt-4 overflow-x-auto rounded-[10px] border border-line bg-panel">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <thead className="border-b border-line text-muted">
            <tr>
              <SortableHeader
                label="Page"
                sortKey="url"
                options={options}
                onSort={sortBy}
              />
              <SortableHeader
                label="Result"
                sortKey="result"
                options={options}
                onSort={sortBy}
              />
              <SortableHeader
                label="Depth"
                sortKey="depth"
                options={options}
                onSort={sortBy}
                alignRight
              />
              {fieldNames.map((name) => (
                <SortableHeader
                  key={name}
                  label={name}
                  sortKey={`field:${name}`}
                  options={options}
                  onSort={sortBy}
                />
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((result, index) => (
              <tr key={`${result.url}-${index}`} className="align-top">
                <td className="max-w-[22rem] min-w-[14rem] px-4 py-2.5">
                  <PageLink
                    url={result.url}
                    render={(text) => marked(text, "url")}
                  />
                  {result.finalUrl && result.finalUrl !== result.url && (
                    <div className="mt-0.5 text-xs text-muted">
                      Redirected to{" "}
                      <PageLink
                        url={result.finalUrl}
                        render={(text) => marked(text, "url")}
                      />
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
                    <FieldCell
                      value={result.fields[name] ?? null}
                      render={(text) => marked(text, `field:${name}`)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="px-4 py-8 text-center text-muted">
            No pages match. Change the search or clear the filters.
          </p>
        )}
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 text-sm text-muted">
        <span className="tabular-nums" aria-live="polite">
          {rows.length === 0
            ? filtered
              ? `No matches among ${results.length} pages`
              : "0 pages"
            : `${currentPage * PAGE_SIZE + 1}–${currentPage * PAGE_SIZE + shown.length} of ${rows.length} ${filtered ? `matching (${results.length} in total)` : "pages"}`}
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

function SortableHeader({
  label,
  sortKey,
  options,
  onSort,
  alignRight = false,
}: {
  label: string;
  sortKey: SortKey;
  options: ResultsViewOptions;
  onSort: (key: SortKey) => void;
  alignRight?: boolean;
}) {
  const active = options.sort === sortKey;
  const direction = active ? options.direction : null;
  return (
    <th
      scope="col"
      aria-sort={
        direction === "asc"
          ? "ascending"
          : direction === "desc"
            ? "descending"
            : undefined
      }
      className="px-2 py-1.5 font-semibold"
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`group inline-flex w-full items-center gap-1 rounded-md px-2 py-1 hover:bg-ground hover:text-ink ${alignRight ? "flex-row-reverse" : ""} ${active ? "text-ink" : ""}`}
      >
        {label}
        <SortIcon direction={direction} />
      </button>
    </th>
  );
}

function SortIcon({ direction }: { direction: "asc" | "desc" | null }) {
  return (
    <svg
      viewBox="0 0 12 12"
      aria-hidden="true"
      className={`size-3 shrink-0 ${direction ? "text-signal" : "text-muted/40 group-hover:text-muted"}`}
    >
      <path
        d="M6 1.5 9 5H3z"
        fill="currentColor"
        opacity={direction === "desc" ? 0.25 : 1}
      />
      <path
        d="M6 10.5 3 7h6z"
        fill="currentColor"
        opacity={direction === "asc" ? 0.25 : 1}
      />
    </svg>
  );
}

function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0) return <>{text}</>;
  return (
    <>
      {highlightParts(text, terms).map((part, index) =>
        part.match ? (
          <mark key={index} className="rounded-sm bg-signal/15 text-inherit">
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

function PageLink({
  url,
  render,
}: {
  url: string;
  render: (text: string) => ReactNode;
}) {
  const short = url.replace(/^https?:\/\/(www\.)?/, "");
  if (!isHttpUrl(url))
    return <span className="font-mono break-all">{render(short)}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={url}
      className="font-mono break-all text-ink underline decoration-line underline-offset-2 hover:decoration-signal"
    >
      {render(short)}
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

function FieldCell({
  value,
  render,
}: {
  value: FieldValue;
  render: (text: string) => ReactNode;
}) {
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
      {render(text)}
    </div>
  );
}
