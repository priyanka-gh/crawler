import { join } from "node:path";

export interface ServerConfig {
  port: number;
  host: string;
  /** SQLite file, or ":memory:" for a throwaway database. */
  databasePath: string;
  crawler: CrawlerConfig;
}

export interface CrawlerConfig {
  userAgent: string;
  requestTimeoutMs: number;
  /** Extra attempts after a timeout, network error, 429 or 5xx. */
  retries: number;
  /** Bodies larger than this are cut off. */
  maxBodyBytes: number;
}

export const DEFAULT_CRAWLER_CONFIG: CrawlerConfig = {
  userAgent: "crawler/0.1",
  requestTimeoutMs: 15_000,
  retries: 2,
  maxBodyBytes: 5 * 1024 * 1024,
};

export function loadConfig(env = process.env): ServerConfig {
  return {
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? "127.0.0.1",
    databasePath: env.DATABASE_PATH ?? join("data", "crawler.db"),
    crawler: {
      ...DEFAULT_CRAWLER_CONFIG,
      userAgent: env.CRAWLER_USER_AGENT ?? DEFAULT_CRAWLER_CONFIG.userAgent,
    },
  };
}
