import { existsSync } from "node:fs";
import { join } from "node:path";

export interface ServerConfig {
  port: number;
  host: string;
  /** Set when running behind a reverse proxy, so client IPs in logs are real. */
  trustProxy: boolean;
  /** SQLite file, or ":memory:" for a throwaway database. */
  databasePath: string;
  /** The built frontend to serve, or null to serve only the API. */
  staticDir: string | null;
  crawler: CrawlerConfig;
  limits: Limits;
}

export interface CrawlerConfig {
  userAgent: string;
  requestTimeoutMs: number;
  /** Extra attempts after a timeout, network error, 429 or 5xx. */
  retries: number;
  /** Bodies larger than this are cut off. */
  maxBodyBytes: number;
  /**
   * Allow requests to loopback, private and other reserved addresses. Off by
   * default so a deployed crawler can't be pointed at internal services; turn
   * it on only for local development.
   */
  allowPrivateNetworks: boolean;
}

export interface Limits {
  /** Crawls one person can have running at once. */
  activeCrawlsPerUser: number;
  /** Crawls one person can start in any 24 hours. */
  crawlsPerUserPerDay: number;
  /** Crawls running at once across everyone. */
  activeCrawlsTotal: number;
  /** Largest page limit a crawl may ask for. */
  maxPagesPerCrawl: number;
}

export const DEFAULT_CRAWLER_CONFIG: CrawlerConfig = {
  userAgent: "crawler/0.1",
  requestTimeoutMs: 15_000,
  retries: 2,
  maxBodyBytes: 5 * 1024 * 1024,
  allowPrivateNetworks: false,
};

export const DEFAULT_LIMITS: Limits = {
  activeCrawlsPerUser: 2,
  crawlsPerUserPerDay: 50,
  activeCrawlsTotal: 10,
  maxPagesPerCrawl: 1000,
};

function positiveInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value === "") return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) {
    throw new Error(`Expected a whole number of at least 1, got "${value}"`);
  }
  return number;
}

export function loadConfig(env = process.env): ServerConfig {
  const staticDir = env.STATIC_DIR ?? "dist";
  return {
    port: positiveInt(env.PORT, 3000),
    host: env.HOST ?? "127.0.0.1",
    trustProxy: env.TRUST_PROXY === "true",
    databasePath: env.DATABASE_PATH ?? join("data", "crawler.db"),
    staticDir: existsSync(join(staticDir, "index.html")) ? staticDir : null,
    crawler: {
      ...DEFAULT_CRAWLER_CONFIG,
      userAgent: env.CRAWLER_USER_AGENT ?? DEFAULT_CRAWLER_CONFIG.userAgent,
      allowPrivateNetworks: env.CRAWLER_ALLOW_PRIVATE_NETWORKS === "true",
    },
    limits: {
      activeCrawlsPerUser: positiveInt(
        env.LIMIT_ACTIVE_CRAWLS_PER_USER,
        DEFAULT_LIMITS.activeCrawlsPerUser,
      ),
      crawlsPerUserPerDay: positiveInt(
        env.LIMIT_CRAWLS_PER_USER_PER_DAY,
        DEFAULT_LIMITS.crawlsPerUserPerDay,
      ),
      activeCrawlsTotal: positiveInt(
        env.LIMIT_ACTIVE_CRAWLS_TOTAL,
        DEFAULT_LIMITS.activeCrawlsTotal,
      ),
      maxPagesPerCrawl: positiveInt(
        env.LIMIT_MAX_PAGES_PER_CRAWL,
        DEFAULT_LIMITS.maxPagesPerCrawl,
      ),
    },
  };
}
