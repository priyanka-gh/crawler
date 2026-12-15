import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export interface User {
  id: string;
  name: string;
  createdAt: string;
  revokedAt: string | null;
  /** Signed in with a guest key rather than a token they were given. */
  guest: boolean;
}

interface UserRow {
  id: string;
  name: string;
  created_at: string;
  revoked_at: string | null;
}

const TOKEN_PREFIX = "crw_";
/** Guest users' ids start with this; their keys are checked by GuestKeys. */
const GUEST_ID_PREFIX = "guest:";

/** Tokens carry 256 random bits, so a plain SHA-256 is enough to store them safely. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newToken(): string {
  return TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

/** A user given by name and token hash, as listed in CRAWLER_USERS. */
export interface UserEntry {
  name: string;
  tokenHash: string;
}

/** People who can sign in, each with one access token. Only token hashes are stored. */
export class UserStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** Creates a user and returns their token; it can't be shown again. */
  add(name: string): { user: User; token: string } {
    const token = newToken();
    const user: User = {
      id: randomUUID(),
      name,
      createdAt: new Date().toISOString(),
      revokedAt: null,
      guest: false,
    };
    this.db
      .prepare(
        `INSERT INTO users (id, name, token_hash, created_at) VALUES (?, ?, ?, ?)`,
      )
      .run(user.id, user.name, hashToken(token), user.createdAt);
    return { user, token };
  }

  /** Replaces a user's token (and re-enables them if revoked). Null if no such user. */
  rotate(name: string): string | null {
    const token = newToken();
    const result = this.db
      .prepare(
        `UPDATE users SET token_hash = ?, revoked_at = NULL WHERE name = ?`,
      )
      .run(hashToken(token), name);
    return Number(result.changes) > 0 ? token : null;
  }

  /** Stops a user's token from working. False if no such user. */
  revoke(name: string): boolean {
    const result = this.db
      .prepare(
        `UPDATE users SET revoked_at = ? WHERE name = ? AND revoked_at IS NULL`,
      )
      .run(new Date().toISOString(), name);
    return Number(result.changes) > 0;
  }

  /**
   * Makes the given list the complete set of people who can sign in: listed
   * users are added or given their listed token, everyone else is revoked.
   * For hosts that wipe the database on restart, where the list lives in a setting.
   */
  syncFrom(entries: UserEntry[]): void {
    const now = new Date().toISOString();
    const freeHash = this.db.prepare(
      `UPDATE users SET token_hash = 'released:' || id, revoked_at = COALESCE(revoked_at, ?)
       WHERE token_hash = ? AND name <> ?`,
    );
    const upsert = this.db.prepare(
      `INSERT INTO users (id, name, token_hash, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (name) DO UPDATE SET token_hash = excluded.token_hash, revoked_at = NULL`,
    );
    const revoke = this.db.prepare(
      `UPDATE users SET revoked_at = ? WHERE name = ? AND revoked_at IS NULL`,
    );
    const listed = new Set(entries.map((entry) => entry.name));

    this.db.exec("BEGIN");
    try {
      for (const { name, tokenHash } of entries) {
        // A hash moved to a different name: the old holder loses it.
        freeHash.run(now, tokenHash, name);
        upsert.run(randomUUID(), name, tokenHash, now);
      }
      for (const user of this.list()) {
        if (!user.guest && !listed.has(user.name)) revoke.run(now, user.name);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * The user for a guest key that GuestKeys has already verified, created on
   * first use (and again after the database is wiped).
   */
  ensureGuest(guestId: string, token: string): User {
    const id = GUEST_ID_PREFIX + guestId;
    this.db
      .prepare(
        `INSERT INTO users (id, name, token_hash, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (id) DO NOTHING`,
      )
      .run(id, `guest-${guestId}`, hashToken(token), new Date().toISOString());
    const row = this.db
      .prepare(
        `SELECT id, name, created_at, revoked_at FROM users WHERE id = ?`,
      )
      .get(id) as unknown as UserRow;
    return toUser(row);
  }

  /** The active user a token belongs to, if any. */
  findByToken(token: string): User | undefined {
    if (!token.startsWith(TOKEN_PREFIX)) return undefined;
    const row = this.db
      .prepare(
        `SELECT id, name, created_at, revoked_at FROM users
         WHERE token_hash = ? AND revoked_at IS NULL`,
      )
      .get(hashToken(token)) as UserRow | undefined;
    return row && toUser(row);
  }

  list(): User[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, created_at, revoked_at FROM users ORDER BY name`,
      )
      .all() as unknown as UserRow[];
    return rows.map(toUser);
  }
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
    guest: row.id.startsWith(GUEST_ID_PREFIX),
  };
}
