import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Opens (creating if needed) the SQLite database and brings its schema up to date. */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      revoked_at TEXT
    );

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

  // Added with sign-in. Crawls made before it have no owner and are visible to no one.
  const crawlColumns = db.prepare(`PRAGMA table_info(crawls)`).all() as {
    name: string;
  }[];
  if (!crawlColumns.some((column) => column.name === "owner_id")) {
    db.exec(`ALTER TABLE crawls ADD COLUMN owner_id TEXT REFERENCES users(id)`);
  }
  db.exec(
    `CREATE INDEX IF NOT EXISTS crawls_owner ON crawls (owner_id, created_at)`,
  );

  return db;
}
