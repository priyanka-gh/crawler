import { createHash, randomBytes, randomUUID } from "node:crypto";
import { all, get, run, type Database } from "../db.ts";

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
  private readonly db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  /** Creates a user and returns their token; it can't be shown again. */
  async add(name: string): Promise<{ user: User; token: string }> {
    const token = newToken();
    const user: User = {
      id: randomUUID(),
      name,
      createdAt: new Date().toISOString(),
      revokedAt: null,
      guest: false,
    };
    await run(
      this.db,
      `INSERT INTO users (id, name, token_hash, created_at) VALUES (?, ?, ?, ?)`,
      [user.id, user.name, hashToken(token), user.createdAt],
    );
    return { user, token };
  }

  /** Replaces a user's token (and re-enables them if revoked). Null if no such user. */
  async rotate(name: string): Promise<string | null> {
    const token = newToken();
    const changed = await run(
      this.db,
      `UPDATE users SET token_hash = ?, revoked_at = NULL WHERE name = ?`,
      [hashToken(token), name],
    );
    return changed > 0 ? token : null;
  }

  /** Stops a user's token from working. False if no such user. */
  async revoke(name: string): Promise<boolean> {
    const changed = await run(
      this.db,
      `UPDATE users SET revoked_at = ? WHERE name = ? AND revoked_at IS NULL`,
      [new Date().toISOString(), name],
    );
    return changed > 0;
  }

  /**
   * Makes the given list the complete set of people who can sign in: listed
   * users are added or given their listed token, everyone else is revoked
   * (guests aren't affected). For hosts where the list lives in a setting.
   */
  async syncFrom(entries: UserEntry[]): Promise<void> {
    const now = new Date().toISOString();
    const statements = entries.flatMap(({ name, tokenHash }) => [
      {
        // A hash moved to a different name: the old holder loses it.
        sql: `UPDATE users SET token_hash = 'released:' || id, revoked_at = COALESCE(revoked_at, ?)
              WHERE token_hash = ? AND name <> ?`,
        args: [now, tokenHash, name],
      },
      {
        sql: `INSERT INTO users (id, name, token_hash, created_at) VALUES (?, ?, ?, ?)
              ON CONFLICT (name) DO UPDATE SET token_hash = excluded.token_hash, revoked_at = NULL`,
        args: [randomUUID(), name, tokenHash, now],
      },
    ]);
    const names = entries.map((entry) => entry.name);
    // "NOT IN ()" isn't valid SQL; with nobody listed, everyone is unlisted.
    const unlisted = names.length
      ? `name NOT IN (${names.map(() => "?").join(", ")})`
      : "1 = 1";
    statements.push({
      sql: `UPDATE users SET revoked_at = ?
            WHERE revoked_at IS NULL AND id NOT LIKE '${GUEST_ID_PREFIX}%' AND ${unlisted}`,
      args: [now, ...names],
    });
    await this.db.batch(statements, "write");
  }

  /**
   * The user for a guest key that GuestKeys has already verified, created on
   * first use.
   */
  async ensureGuest(guestId: string, token: string): Promise<User> {
    const id = GUEST_ID_PREFIX + guestId;
    const [, selected] = await this.db.batch(
      [
        {
          sql: `INSERT INTO users (id, name, token_hash, created_at) VALUES (?, ?, ?, ?)
                ON CONFLICT (id) DO NOTHING`,
          args: [
            id,
            `guest-${guestId}`,
            hashToken(token),
            new Date().toISOString(),
          ],
        },
        {
          sql: `SELECT id, name, created_at, revoked_at FROM users WHERE id = ?`,
          args: [id],
        },
      ],
      "write",
    );
    return toUser(selected.rows[0] as unknown as UserRow);
  }

  /** The active user a token belongs to, if any. */
  async findByToken(token: string): Promise<User | undefined> {
    if (!token.startsWith(TOKEN_PREFIX)) return undefined;
    const row = await get<UserRow>(
      this.db,
      `SELECT id, name, created_at, revoked_at FROM users
       WHERE token_hash = ? AND revoked_at IS NULL`,
      [hashToken(token)],
    );
    return row && toUser(row);
  }

  async list(): Promise<User[]> {
    const rows = await all<UserRow>(
      this.db,
      `SELECT id, name, created_at, revoked_at FROM users ORDER BY name`,
    );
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
