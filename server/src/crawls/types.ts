export type CrawlStatus =
  "queued" | "running" | "completed" | "cancelled" | "failed";

/** A named value to pull out of every HTML page with a CSS selector. */
export interface FieldRule {
  name: string;
  selector: string;
  /** Read this attribute instead of the element's text. `href` and `src` are made absolute. */
  attribute?: string;
  /** Return every match as an array instead of the first match. */
  multiple?: boolean;
}

export interface CrawlRequest {
  startUrls: string[];
  maxDepth?: number;
  maxPages?: number;
  sameDomain?: boolean;
  concurrency?: number;
  delayMs?: number;
  fields?: FieldRule[];
}

export interface CrawlSettings {
  startUrls: string[];
  maxDepth: number;
  maxPages: number;
  /** Only follow links to the hosts of the start URLs. */
  sameDomain: boolean;
  /** Pages fetched at the same time, across all hosts. */
  concurrency: number;
  /** Minimum gap between requests to one host; robots.txt Crawl-delay can raise it. */
  delayMs: number;
  fields: FieldRule[];
}

export interface Crawl {
  id: string;
  status: CrawlStatus;
  settings: CrawlSettings;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  pagesCrawled: number;
  error: string | null;
  /** Set while the crawl has a public read-only link: /s/<shareId>. */
  shareId: string | null;
}

export type FieldValue = string | string[] | null;

export interface PageResult {
  url: string;
  /** Where the request ended up after redirects; null when no response came back. */
  finalUrl: string | null;
  depth: number;
  statusCode: number | null;
  contentType: string | null;
  fetchedAt: string;
  fields: Record<string, FieldValue>;
  error: string | null;
}
