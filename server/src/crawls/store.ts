import { randomUUID } from "node:crypto";
import { all, get, run, type Database } from "../db.ts";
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
  share_id: string | null;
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

/** Crawls and their page results. Every crawl belongs to one user. */
export class CrawlStore {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  /**
   * Crawls left queued or running by a previous process can't resume, so they
   * are marked failed. Call once at startup.
   */
  failInterrupted(): Promise<number> {
    return run(
      this.db,
      `UPDATE crawls SET status = 'failed', finished_at = ?, error = 'Interrupted by a server restart'
       WHERE status IN ('queued', 'running')`,
      [new Date().toISOString()],
    );
  }

  async create(settings: CrawlSettings, ownerId: string): Promise<Crawl> {
    const crawl: Crawl = {
      id: randomUUID(),
      status: "queued",
      settings,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      pagesCrawled: 0,
      error: null,
      shareId: null,
    };
    await run(
      this.db,
      `INSERT INTO crawls (id, status, settings, created_at, owner_id)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO NOTHING`,
      [
        crawl.id,
        crawl.status,
        JSON.stringify(settings),
        crawl.createdAt,
        ownerId,
      ],
    );
    return crawl;
  }

  /** One user's crawls, newest first. */
  async list(ownerId: string): Promise<Crawl[]> {
    const rows = await all<CrawlRow>(
      this.db,
      `SELECT * FROM crawls WHERE owner_id = ? ORDER BY created_at DESC`,
      [ownerId],
    );
    return rows.map(toCrawl);
  }

  /** A crawl by id; with `ownerId`, only if that user owns it. */
  async get(id: string, ownerId?: string): Promise<Crawl | undefined> {
    const row =
      ownerId === undefined
        ? await get<CrawlRow>(this.db, `SELECT * FROM crawls WHERE id = ?`, [
            id,
          ])
        : await get<CrawlRow>(
            this.db,
            `SELECT * FROM crawls WHERE id = ? AND owner_id = ?`,
            [id, ownerId],
          );
    return row && toCrawl(row);
  }

  /** The crawl a share link points to, if it's still shared. */
  async getShared(shareId: string): Promise<Crawl | undefined> {
    const row = await get<CrawlRow>(
      this.db,
      `SELECT * FROM crawls WHERE share_id = ?`,
      [shareId],
    );
    return row && toCrawl(row);
  }

  /**
   * Sets or (with null) removes a crawl's share id. Returns the updated crawl,
   * or undefined if the user doesn't own it.
   */
  async setShareId(
    id: string,
    ownerId: string,
    shareId: string | null,
  ): Promise<Crawl | undefined> {
    await run(
      this.db,
      `UPDATE crawls SET share_id = ? WHERE id = ? AND owner_id = ?`,
      [shareId, id, ownerId],
    );
    return this.get(id, ownerId);
  }

  /**
   * What a user's next crawl would run into: their running crawls, crawls
   * they started since `sinceIso`, and everyone's running crawls. One query.
   */
  async usage(
    ownerId: string,
    sinceIso: string,
  ): Promise<{ active: number; recent: number; activeTotal: number }> {
    const row = await get<{
      active: number;
      recent: number;
      active_total: number;
    }>(
      this.db,
      `SELECT
         (SELECT COUNT(*) FROM crawls WHERE status IN ('queued', 'running') AND owner_id = ?) AS active,
         (SELECT COUNT(*) FROM crawls WHERE owner_id = ? AND created_at >= ?) AS recent,
         (SELECT COUNT(*) FROM crawls WHERE status IN ('queued', 'running')) AS active_total`,
      [ownerId, ownerId, sinceIso],
    );
    return {
      active: Number(row?.active ?? 0),
      recent: Number(row?.recent ?? 0),
      activeTotal: Number(row?.active_total ?? 0),
    };
  }

  async update(id: string, changes: CrawlChanges): Promise<void> {
    const keys = Object.keys(changes) as (keyof CrawlChanges)[];
    if (keys.length === 0) return;
    const assignments = keys.map((key) => `${COLUMN_FOR[key]} = ?`).join(", ");
    await run(this.db, `UPDATE crawls SET ${assignments} WHERE id = ?`, [
      ...keys.map((key) => changes[key] ?? null),
      id,
    ]);
  }

  /**
   * Stores one page's result and updates the crawl's page count, together.
   * Safe to repeat: a page already saved isn't saved again, and the count is
   * recounted rather than bumped (a crawl visits each URL once).
   */
  async addResult(crawlId: string, result: PageResult): Promise<void> {
    await this.db.batch(
      [
        {
          sql: `INSERT INTO page_results
                  (crawl_id, url, final_url, depth, status_code, content_type, fetched_at, fields, error)
                SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
                WHERE NOT EXISTS (
                  SELECT 1 FROM page_results WHERE crawl_id = ? AND url = ?
                )`,
          args: [
            crawlId,
            result.url,
            result.finalUrl,
            result.depth,
            result.statusCode,
            result.contentType,
            result.fetchedAt,
            JSON.stringify(result.fields),
            result.error,
            crawlId,
            result.url,
          ],
        },
        {
          sql: `UPDATE crawls SET pages_crawled =
                  (SELECT COUNT(*) FROM page_results WHERE crawl_id = ?)
                WHERE id = ?`,
          args: [crawlId, crawlId],
        },
      ],
      "write",
    );
  }

  async getResults(
    crawlId: string,
    { offset, limit }: { offset: number; limit: number },
  ): Promise<{ items: PageResult[]; total: number }> {
    const [count, page] = await this.db.batch(
      [
        {
          sql: `SELECT COUNT(*) AS total FROM page_results WHERE crawl_id = ?`,
          args: [crawlId],
        },
        {
          sql: `SELECT * FROM page_results WHERE crawl_id = ? ORDER BY seq LIMIT ? OFFSET ?`,
          args: [crawlId, limit, offset],
        },
      ],
      "read",
    );
    const rows = page.rows as unknown as ResultRow[];
    return {
      items: rows.map(toPageResult),
      total: Number(count.rows[0]?.total ?? 0),
    };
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
    pagesCrawled: Number(row.pages_crawled),
    error: row.error,
    shareId: row.share_id ?? null,
  };
}

function toPageResult(row: ResultRow): PageResult {
  return {
    url: row.url,
    finalUrl: row.final_url,
    depth: Number(row.depth),
    statusCode: row.status_code === null ? null : Number(row.status_code),
    contentType: row.content_type,
    fetchedAt: row.fetched_at,
    fields: JSON.parse(row.fields) as Record<string, FieldValue>,
    error: row.error,
  };
}
