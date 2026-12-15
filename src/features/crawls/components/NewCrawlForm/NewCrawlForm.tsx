import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/Button/Button";
import { inputClass } from "@/components/ui/inputClass";
import { createCrawl, errorMessage } from "../../services/crawlsApi";
import type { CrawlRequest, CrawlSettings } from "../../types";
import type { CopiedSettings } from "../../utils/rerun";

interface FieldRow {
  key: number;
  name: string;
  selector: string;
  attribute: string;
  multiple: boolean;
}

let nextKey = 1;
const newRow = (name = "", selector = ""): FieldRow => ({
  key: nextKey++,
  name,
  selector,
  attribute: "",
  multiple: false,
});

function rowsFrom(fields: CrawlSettings["fields"]): FieldRow[] {
  return fields.map((field) => ({
    key: nextKey++,
    name: field.name,
    selector: field.selector,
    attribute: field.attribute ?? "",
    multiple: field.multiple ?? false,
  }));
}

/** "example.com/shop" → "https://example.com/shop"; blank lines dropped. */
function parseStartUrls(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) =>
      /^[a-z][a-z\d+.-]*:\/\//i.test(line) ? line : `https://${line}`,
    );
}

export interface NewCrawlFormProps {
  /** Start from another crawl's settings instead of the defaults. */
  copied?: CopiedSettings | null;
  /** Goes back to a blank form. */
  onClearCopy?: () => void;
}

export function NewCrawlForm({ copied, onClearCopy }: NewCrawlFormProps) {
  const navigate = useNavigate();
  const initial = copied?.settings;
  const [urls, setUrls] = useState(initial?.startUrls.join("\n") ?? "");
  const [maxDepth, setMaxDepth] = useState(String(initial?.maxDepth ?? 2));
  const [maxPages, setMaxPages] = useState(String(initial?.maxPages ?? 100));
  const [sameDomain, setSameDomain] = useState(initial?.sameDomain ?? true);
  const [delayMs, setDelayMs] = useState(String(initial?.delayMs ?? 1000));
  const [concurrency, setConcurrency] = useState(
    String(initial?.concurrency ?? 4),
  );
  const [fields, setFields] = useState<FieldRow[]>(() =>
    initial?.fields.length
      ? rowsFrom(initial.fields)
      : [newRow("title", "title")],
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const updateField = (key: number, change: Partial<FieldRow>) =>
    setFields((rows) =>
      rows.map((row) => (row.key === key ? { ...row, ...change } : row)),
    );

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const startUrls = parseStartUrls(urls);
    if (startUrls.length === 0) {
      setError("Add at least one start URL.");
      return;
    }
    const request: CrawlRequest = {
      startUrls,
      maxDepth: Number(maxDepth),
      maxPages: Number(maxPages),
      sameDomain,
      delayMs: Number(delayMs),
      concurrency: Number(concurrency),
      fields: fields
        .filter((row) => row.name.trim() || row.selector.trim())
        .map((row) => ({
          name: row.name.trim(),
          selector: row.selector.trim(),
          ...(row.attribute.trim() && { attribute: row.attribute.trim() }),
          ...(row.multiple && { multiple: true }),
        })),
    };

    setSubmitting(true);
    setError(null);
    try {
      const crawl = await createCrawl(request);
      void navigate(`/crawls/${crawl.id}`);
    } catch (caught) {
      setError(errorMessage(caught));
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={onSubmit}
      className="rounded-[10px] border border-line bg-panel p-5 sm:p-7"
      noValidate
    >
      <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight">
        Start a crawl
      </h1>
      {copied && (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-signal/30 bg-signal/5 px-4 py-2.5 text-sm">
          <span>
            Filled in from the crawl of{" "}
            <strong className="font-semibold">{copied.from}</strong>. Change
            anything, then start it.
          </span>
          {onClearCopy && (
            <button
              type="button"
              onClick={onClearCopy}
              className="font-semibold text-signal hover:underline"
            >
              Start from a blank form
            </button>
          )}
        </p>
      )}

      <div className="mt-6 space-y-6">
        <Labelled
          label="Start URLs"
          hint="One per line. The crawl follows links from these pages."
        >
          {(id, hintId) => (
            <textarea
              id={id}
              aria-describedby={hintId}
              value={urls}
              onChange={(event) => {
                setUrls(event.target.value);
                setError(null);
              }}
              rows={3}
              required
              spellCheck={false}
              autoCapitalize="off"
              placeholder="https://example.com/"
              className={`${inputClass} font-mono text-sm`}
            />
          )}
        </Labelled>

        <div className="grid gap-5 sm:grid-cols-2">
          <Labelled
            label="Link depth"
            hint="How many clicks away from a start page to go."
          >
            {(id, hintId) => (
              <input
                id={id}
                aria-describedby={hintId}
                type="number"
                min={0}
                max={10}
                value={maxDepth}
                onChange={(event) => setMaxDepth(event.target.value)}
                className={`${inputClass} tabular-nums`}
              />
            )}
          </Labelled>
          <Labelled
            label="Page limit"
            hint="The crawl stops after this many pages."
          >
            {(id, hintId) => (
              <input
                id={id}
                aria-describedby={hintId}
                type="number"
                min={1}
                max={10000}
                value={maxPages}
                onChange={(event) => setMaxPages(event.target.value)}
                className={`${inputClass} tabular-nums`}
              />
            )}
          </Labelled>
        </div>

        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            aria-describedby="same-domain-hint"
            checked={sameDomain}
            onChange={(event) => setSameDomain(event.target.checked)}
            className="mt-1 size-4 accent-signal"
          />
          <span>
            <span className="font-semibold">Stay on the start sites</span>
            <span id="same-domain-hint" className="block text-sm text-muted">
              Links to other websites aren't visited.
            </span>
          </span>
        </label>

        <details className="group rounded-md border border-line">
          <summary className="cursor-pointer list-none rounded-md px-4 py-3 font-semibold select-none marker:hidden">
            <svg
              viewBox="0 0 16 16"
              aria-hidden="true"
              className="mr-1.5 inline size-4 -translate-y-px text-muted transition-transform group-open:rotate-90"
            >
              <path
                d="M6 4l4 4-4 4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Request pacing{" "}
            <span className="ml-1 font-normal text-muted">
              {delayMs || 0} ms between requests to a site, {concurrency || 1}{" "}
              at once
            </span>
          </summary>
          <div className="grid gap-5 border-t border-line px-4 py-4 sm:grid-cols-2">
            <Labelled
              label="Delay per site (ms)"
              hint="A site's robots.txt can ask for a longer delay."
            >
              {(id, hintId) => (
                <input
                  id={id}
                  aria-describedby={hintId}
                  type="number"
                  min={0}
                  max={60000}
                  step={100}
                  value={delayMs}
                  onChange={(event) => setDelayMs(event.target.value)}
                  className={`${inputClass} tabular-nums`}
                />
              )}
            </Labelled>
            <Labelled
              label="Pages at once"
              hint="Across all sites, from 1 to 10."
            >
              {(id, hintId) => (
                <input
                  id={id}
                  aria-describedby={hintId}
                  type="number"
                  min={1}
                  max={10}
                  value={concurrency}
                  onChange={(event) => setConcurrency(event.target.value)}
                  className={`${inputClass} tabular-nums`}
                />
              )}
            </Labelled>
          </div>
        </details>

        <fieldset>
          <legend className="font-semibold">Fields to extract</legend>
          <p className="mt-0.5 text-sm text-muted">
            A CSS selector picks the element on each page. Leave the attribute
            empty to take its text.
          </p>

          <div className="mt-3 space-y-3">
            {fields.map((row, index) => (
              <div
                key={row.key}
                className="grid grid-cols-2 gap-2 rounded-md border border-line p-3 sm:grid-cols-[8rem_1fr_7rem_auto_auto] sm:items-center sm:border-0 sm:p-0"
              >
                <input
                  aria-label={`Field ${index + 1} name`}
                  value={row.name}
                  onChange={(event) =>
                    updateField(row.key, { name: event.target.value })
                  }
                  placeholder="price"
                  spellCheck={false}
                  className={`${inputClass} text-sm`}
                />
                <input
                  aria-label={`Field ${index + 1} CSS selector`}
                  value={row.selector}
                  onChange={(event) =>
                    updateField(row.key, { selector: event.target.value })
                  }
                  placeholder=".product .price"
                  spellCheck={false}
                  autoCapitalize="off"
                  className={`${inputClass} font-mono text-sm`}
                />
                <input
                  aria-label={`Field ${index + 1} attribute (optional)`}
                  value={row.attribute}
                  onChange={(event) =>
                    updateField(row.key, { attribute: event.target.value })
                  }
                  placeholder="attribute"
                  spellCheck={false}
                  autoCapitalize="off"
                  className={`${inputClass} font-mono text-sm`}
                />
                <div className="flex items-center justify-between gap-2 sm:contents">
                  <label className="flex items-center gap-2 text-sm whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={row.multiple}
                      onChange={(event) =>
                        updateField(row.key, { multiple: event.target.checked })
                      }
                      className="size-4 accent-signal"
                    />
                    All matches
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setFields((rows) => rows.filter((r) => r.key !== row.key))
                    }
                    aria-label={`Remove field ${row.name || index + 1}`}
                    className="rounded-md px-2 py-1 text-xl leading-none text-muted hover:bg-ground hover:text-fail sm:justify-self-end"
                  >
                    ×
                  </button>
                </div>
              </div>
            ))}
          </div>
          <Button
            className="mt-3"
            onClick={() => setFields((rows) => [...rows, newRow()])}
          >
            Add field
          </Button>
        </fieldset>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-6 rounded-md border border-fail/30 bg-fail/5 px-4 py-3 text-sm text-fail"
        >
          {error}
        </p>
      )}

      <div className="mt-7 border-t border-line pt-5">
        <Button type="submit" variant="primary" disabled={submitting}>
          {submitting ? "Starting crawl…" : "Start crawl"}
        </Button>
      </div>
    </form>
  );
}

function Labelled({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: (id: string, hintId: string) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div>
      <label htmlFor={id} className="block font-semibold">
        {label}
      </label>
      <p id={hintId} className="mb-2 text-sm text-muted">
        {hint}
      </p>
      {children(id, hintId)}
    </div>
  );
}
