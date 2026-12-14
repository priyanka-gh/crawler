export type CrawlStatus = "queued" | "running" | "completed" | "failed";

export interface CrawlRequest {
  startUrls: string[];
  maxDepth?: number;
  maxPages?: number;
}

export interface CrawlSettings {
  startUrls: string[];
  maxDepth: number;
  maxPages: number;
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
}

export interface PageResult {
  url: string;
  depth: number;
  statusCode: number | null;
  fetchedAt: string;
  fields: Record<string, string | null>;
  error: string | null;
}
