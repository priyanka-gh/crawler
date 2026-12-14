import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export interface User {
  id: string;
  name: string;
  createdAt: string;
  revokedAt: string | null;
}

interface UserRow {
  id: string;
  name: string;
  created_at: string;
  revoked_at: string | null;
}

const TOKEN_PREFIX = "crw_";

/** Tokens carry 256 random bits, so a plain SHA-256 is enough to store them safely. */
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function newToken(): string {
  return TOKEN_PREFIX + randomBytes(32).toString("base64url");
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
  };
}
