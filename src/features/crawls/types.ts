// The API's types come straight from the server, so the two can't drift apart.
export type {
  Crawl,
  CrawlRequest,
  CrawlSettings,
  CrawlStatus,
  FieldRule,
  FieldValue,
  PageResult,
} from "../../../server/src/crawls/types.ts";

import type { PageResult } from "../../../server/src/crawls/types.ts";

export interface ResultsPage {
  items: PageResult[];
  total: number;
  offset: number;
  limit: number;
}
