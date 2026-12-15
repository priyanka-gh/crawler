import { createClient, type Client, type InArgs } from "@libsql/client";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

/**
 * The database: a local SQLite file, ":memory:", or a hosted libSQL database
 * such as Turso (a libsql:// or https:// URL). Every call is async, because a
 * hosted database is a network call away.
 */
export type Database = Client;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    revoked_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS crawls (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    settings TEXT NOT NULL,
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT,
    pages_crawled INTEGER NOT NULL DEFAULT 0,
    error TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS page_results (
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
  )`,
  `CREATE INDEX IF NOT EXISTS page_results_crawl ON page_results (crawl_id, seq)`,
];

/** Columns added after the first release, created on databases that lack them. */
const ADDED_CRAWL_COLUMNS: Record<string, string> = {
  // Added with sign-in. Crawls made before it have no owner and are visible to no one.
  owner_id: `ALTER TABLE crawls ADD COLUMN owner_id TEXT REFERENCES users(id)`,
  // Added with share links: an unguessable id for a read-only public view.
  share_id: `ALTER TABLE crawls ADD COLUMN share_id TEXT`,
};

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS crawls_owner ON crawls (owner_id, created_at)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS crawls_share ON crawls (share_id)`,
];

function isRemote(location: string): boolean {
  return /^(libsql|https?|wss?):\/\//i.test(location);
}

/**
 * Connects to the database without touching it yet; call `prepareDatabase`
 * before the first query. `location` is a file path, ":memory:", or a
 * libsql:// URL with `authToken`.
 */
export function connectDatabase(
  location: string,
  authToken?: string,
): Database {
  let url = location;
  if (
    location !== ":memory:" &&
    !isRemote(location) &&
    !location.startsWith("file:")
  ) {
    mkdirSync(dirname(location), { recursive: true });
    url = `file:${location}`;
  }
  return createClient({ url, authToken });
}

/** Creates the tables (or adds what's missing) and sets local-file options. */
export async function prepareDatabase(
  db: Database,
  location: string,
): Promise<void> {
  if (!isRemote(location)) {
    // Local files only: a hosted database manages these itself.
    await db.execute("PRAGMA busy_timeout = 5000");
    if (location !== ":memory:") await db.execute("PRAGMA journal_mode = WAL");
    await db.execute("PRAGMA foreign_keys = ON");
  }

  await db.batch(SCHEMA, "write");
  const columns = await db.execute(`PRAGMA table_info(crawls)`);
  const existing = new Set(columns.rows.map((row) => String(row.name)));
  const missing = Object.entries(ADDED_CRAWL_COLUMNS)
    .filter(([column]) => !existing.has(column))
    .map(([, sql]) => sql);
  await db.batch([...missing, ...INDEXES], "write");
}

/** Connects and prepares in one step, for scripts and tests. */
export async function openDatabase(
  location: string,
  authToken?: string,
): Promise<Database> {
  const db = connectDatabase(location, authToken);
  await prepareDatabase(db, location);
  return db;
}

// Small helpers so stores read like the queries they run.

export async function all<T>(
  db: Database,
  sql: string,
  args: InArgs = [],
): Promise<T[]> {
  const result = await db.execute({ sql, args });
  return result.rows as unknown as T[];
}

export async function get<T>(
  db: Database,
  sql: string,
  args: InArgs = [],
): Promise<T | undefined> {
  return (await all<T>(db, sql, args))[0];
}

/** Runs a statement and returns how many rows it changed. */
export async function run(
  db: Database,
  sql: string,
  args: InArgs = [],
): Promise<number> {
  const result = await db.execute({ sql, args });
  return result.rowsAffected;
}
