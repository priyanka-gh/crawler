import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  Crawl,
  CrawlSettings,
  CrawlStatus,
  FieldValue,
  PageResult,
} from "./types.ts";

interface CrawlRow {
  id: string;
  status: CrawlStatus;
  settings: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  pages_crawled: number;
  error: string | null;
}

interface ResultRow {
  url: string;
  final_url: string | null;
  depth: number;
  status_code: number | null;
  content_type: string | null;
  fetched_at: string;
  fields: string;
  error: string | null;
}

type CrawlChanges = Partial<
  Pick<Crawl, "status" | "startedAt" | "finishedAt" | "error">
>;

const COLUMN_FOR: Record<keyof CrawlChanges, string> = {
  status: "status",
  startedAt: "started_at",
  finishedAt: "finished_at",
  error: "error",
};

/** Crawls and their page results, kept in SQLite (Node's built-in node:sqlite). */
export class CrawlStore {
  private db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS crawls (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        settings TEXT NOT NULL,
        created_at TEXT NOT NULL,
        started_at TEXT,
        finished_at TEXT,
        pages_crawled INTEGER NOT NULL DEFAULT 0,
        error TEXT
      );
      CREATE TABLE IF NOT EXISTS page_results (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        crawl_id TEXT NOT NULL REFERENCES crawls(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        final_url TEXT,
        depth INTEGER NOT NULL,
        status_code INTEGER,
        content_type TEXT,
        fetched_at TEXT NOT NULL,
        fields TEXT NOT NULL,
        error TEXT
      );
      CREATE INDEX IF NOT EXISTS page_results_crawl ON page_results (crawl_id, seq);
    `);
  }

  /**
   * Crawls left queued or running by a previous process can't resume, so they
   * are marked failed. Call once at startup.
   */
  failInterrupted(): number {
    const result = this.db
      .prepare(
        `UPDATE crawls SET status = 'failed', finished_at = ?, error = 'Interrupted by a server restart'
         WHERE status IN ('queued', 'running')`,
      )
      .run(new Date().toISOString());
    return Number(result.changes);
  }

  create(settings: CrawlSettings): Crawl {
    const crawl: Crawl = {
      id: randomUUID(),
      status: "queued",
      settings,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      pagesCrawled: 0,
      error: null,
    };
    this.db
      .prepare(
        `INSERT INTO crawls (id, status, settings, created_at) VALUES (?, ?, ?, ?)`,
      )
      .run(crawl.id, crawl.status, JSON.stringify(settings), crawl.createdAt);
    return crawl;
  }

  list(): Crawl[] {
    const rows = this.db
      .prepare(`SELECT * FROM crawls ORDER BY created_at DESC`)
      .all() as unknown as CrawlRow[];
    return rows.map(toCrawl);
  }

  get(id: string): Crawl | undefined {
    const row = this.db.prepare(`SELECT * FROM crawls WHERE id = ?`).get(id) as
      CrawlRow | undefined;
    return row && toCrawl(row);
  }

  update(id: string, changes: CrawlChanges): void {
    const keys = Object.keys(changes) as (keyof CrawlChanges)[];
    if (keys.length === 0) return;
    const assignments = keys.map((key) => `${COLUMN_FOR[key]} = ?`).join(", ");
    this.db
      .prepare(`UPDATE crawls SET ${assignments} WHERE id = ?`)
      .run(...keys.map((key) => changes[key] ?? null), id);
  }

  /** Stores one page's result and bumps the crawl's page count. */
  addResult(crawlId: string, result: PageResult): void {
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `INSERT INTO page_results
             (crawl_id, url, final_url, depth, status_code, content_type, fetched_at, fields, error)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          crawlId,
          result.url,
          result.finalUrl,
          result.depth,
          result.statusCode,
          result.contentType,
          result.fetchedAt,
          JSON.stringify(result.fields),
          result.error,
        );
      this.db
        .prepare(
          `UPDATE crawls SET pages_crawled = pages_crawled + 1 WHERE id = ?`,
        )
        .run(crawlId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  getResults(
    crawlId: string,
    { offset, limit }: { offset: number; limit: number },
  ): { items: PageResult[]; total: number } {
    const { total } = this.db
      .prepare(`SELECT COUNT(*) AS total FROM page_results WHERE crawl_id = ?`)
      .get(crawlId) as { total: number };
    const rows = this.db
      .prepare(
        `SELECT * FROM page_results WHERE crawl_id = ? ORDER BY seq LIMIT ? OFFSET ?`,
      )
      .all(crawlId, limit, offset) as unknown as ResultRow[];
    return { items: rows.map(toPageResult), total };
  }

  close(): void {
    this.db.close();
  }
}

function toCrawl(row: CrawlRow): Crawl {
  return {
    id: row.id,
    status: row.status,
    settings: JSON.parse(row.settings) as CrawlSettings,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    pagesCrawled: row.pages_crawled,
    error: row.error,
  };
}

function toPageResult(row: ResultRow): PageResult {
  return {
    url: row.url,
    finalUrl: row.final_url,
    depth: row.depth,
    statusCode: row.status_code,
    contentType: row.content_type,
    fetchedAt: row.fetched_at,
    fields: JSON.parse(row.fields) as Record<string, FieldValue>,
    error: row.error,
  };
}
