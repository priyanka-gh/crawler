import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { UserEntry } from "./users/store.ts";

export interface ServerConfig {
  port: number;
  host: string;
  /** Set when running behind a reverse proxy, so client IPs in logs are real. */
  trustProxy: boolean;
  /**
   * SQLite file, ":memory:" for a throwaway database, or a hosted libSQL
   * database's URL (libsql://…), from DATABASE_URL.
   */
  databasePath: string;
  /** Auth token for a hosted database. */
  databaseAuthToken: string | undefined;
  /** The built frontend to serve, or null to serve only the API. */
  staticDir: string | null;
  crawler: CrawlerConfig;
  limits: Limits;
  /**
   * Who can sign in, from CRAWLER_USERS. When set, it replaces the users in the
   * database on every start; null leaves them to `npm run users`.
   */
  users: UserEntry[] | null;
  /** Let anyone use the crawler with a guest key made on their first visit. */
  guestAccess: boolean;
  /**
   * Signs guest keys. Set SECRET so keys survive restarts; without it a random
   * one is made, and guests get new keys after each restart.
   */
  secret: string;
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
  /** Guest keys one IP address can get in an hour. */
  guestKeysPerIpPerHour: number;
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
  guestKeysPerIpPerHour: 5,
};

function positiveInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value === "") return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) {
    throw new Error(`Expected a whole number of at least 1, got "${value}"`);
  }
  return number;
}

/**
 * Reads CRAWLER_USERS: comma-separated `name:tokenHash` pairs, as printed by
 * `npm run users -- key <name>`.
 */
export function parseUsers(value: string | undefined): UserEntry[] | null {
  if (value === undefined || value.trim() === "") return null;
  const entries: UserEntry[] = [];
  for (const part of value.split(",")) {
    if (part.trim() === "") continue;
    const match = /^\s*([^:]+?)\s*:\s*([0-9a-f]{64})\s*$/i.exec(part);
    if (!match) {
      throw new Error(
        `CRAWLER_USERS: expected "name:hash" with a 64-character hash, got "${part.trim().slice(0, 40)}". Make entries with: npm run users -- key <name>`,
      );
    }
    const [, name, hash] = match;
    const tokenHash = hash.toLowerCase();
    if (entries.some((entry) => entry.name === name)) {
      throw new Error(`CRAWLER_USERS lists "${name}" twice.`);
    }
    if (entries.some((entry) => entry.tokenHash === tokenHash)) {
      throw new Error(
        `CRAWLER_USERS gives "${name}" the same token as someone else.`,
      );
    }
    entries.push({ name, tokenHash });
  }
  return entries;
}

export function loadConfig(env = process.env): ServerConfig {
  const staticDir = env.STATIC_DIR ?? "dist";
  return {
    port: positiveInt(env.PORT, 3000),
    host: env.HOST ?? "127.0.0.1",
    trustProxy: env.TRUST_PROXY === "true",
    databasePath:
      env.DATABASE_URL || env.DATABASE_PATH || join("data", "crawler.db"),
    databaseAuthToken: env.DATABASE_AUTH_TOKEN || undefined,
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
      guestKeysPerIpPerHour: positiveInt(
        env.LIMIT_GUEST_KEYS_PER_IP_PER_HOUR,
        DEFAULT_LIMITS.guestKeysPerIpPerHour,
      ),
    },
    users: parseUsers(env.CRAWLER_USERS),
    guestAccess: env.GUEST_ACCESS === "true",
    secret: env.SECRET || randomBytes(32).toString("hex"),
  };
}
