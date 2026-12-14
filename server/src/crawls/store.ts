import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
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

/** Crawls and their page results, kept in SQLite. Every crawl belongs to one user. */
export class CrawlStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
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

  create(settings: CrawlSettings, ownerId: string): Crawl {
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
        `INSERT INTO crawls (id, status, settings, created_at, owner_id)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        crawl.id,
        crawl.status,
        JSON.stringify(settings),
        crawl.createdAt,
        ownerId,
      );
    return crawl;
  }

  /** One user's crawls, newest first. */
  list(ownerId: string): Crawl[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM crawls WHERE owner_id = ? ORDER BY created_at DESC`,
      )
      .all(ownerId) as unknown as CrawlRow[];
    return rows.map(toCrawl);
  }

  /** A crawl by id; with `ownerId`, only if that user owns it. */
  get(id: string, ownerId?: string): Crawl | undefined {
    const row = (
      ownerId === undefined
        ? this.db.prepare(`SELECT * FROM crawls WHERE id = ?`).get(id)
        : this.db
            .prepare(`SELECT * FROM crawls WHERE id = ? AND owner_id = ?`)
            .get(id, ownerId)
    ) as CrawlRow | undefined;
    return row && toCrawl(row);
  }

  /** Queued or running crawls, for one user or (without `ownerId`) everyone. */
  countActive(ownerId?: string): number {
    const sql = `SELECT COUNT(*) AS n FROM crawls WHERE status IN ('queued', 'running')`;
    const row = (
      ownerId === undefined
        ? this.db.prepare(sql).get()
        : this.db.prepare(`${sql} AND owner_id = ?`).get(ownerId)
    ) as { n: number };
    return row.n;
  }

  /** Crawls a user started at or after `sinceIso`. */
  countCreatedSince(ownerId: string, sinceIso: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM crawls WHERE owner_id = ? AND created_at >= ?`,
      )
      .get(ownerId, sinceIso) as { n: number };
    return row.n;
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
