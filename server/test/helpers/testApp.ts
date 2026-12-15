import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { buildApp } from "../../src/app.ts";
import {
  DEFAULT_CRAWLER_CONFIG,
  DEFAULT_LIMITS,
  type Limits,
  type ServerConfig,
} from "../../src/config.ts";
import type { Crawl } from "../../src/crawls/types.ts";
import { openDatabase } from "../../src/db.ts";
import { UserStore } from "../../src/users/store.ts";

/** A throwaway directory for a test's database; call `remove` when done. */
export function tempDatabase() {
  const dir = mkdtempSync(join(tmpdir(), "crawler-test-"));
  return {
    path: join(dir, "crawler.db"),
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}

export function testConfig(
  databasePath: string,
  overrides: {
    allowPrivateNetworks?: boolean;
    limits?: Partial<Limits>;
    guestAccess?: boolean;
  } = {},
): ServerConfig {
  return {
    port: 0,
    host: "127.0.0.1",
    trustProxy: false,
    databasePath,
    databaseAuthToken: undefined,
    staticDir: null,
    crawler: {
      ...DEFAULT_CRAWLER_CONFIG,
      requestTimeoutMs: 1000,
      retries: 1,
      // Tests crawl a site on 127.0.0.1, which is blocked by default.
      allowPrivateNetworks: overrides.allowPrivateNetworks ?? true,
    },
    limits: { ...DEFAULT_LIMITS, ...overrides.limits },
    users: null,
    guestAccess: overrides.guestAccess ?? false,
    secret: "test-secret",
  };
}

/** Adds users straight to the database and returns their tokens. */
export async function addUsers(databasePath: string, ...names: string[]) {
  const db = await openDatabase(databasePath);
  const users = new UserStore(db);
  const tokens: Record<string, string> = {};
  for (const name of names) tokens[name] = (await users.add(name)).token;
  db.close();
  return tokens;
}

export interface ApiResponse {
  status: number;
  headers: Record<string, unknown>;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** An app with users alice and bob, and helpers to call the API as either. */
export async function startTestApp(
  overrides: Parameters<typeof testConfig>[1] = {},
) {
  const database = tempDatabase();
  const tokens = await addUsers(database.path, "alice", "bob");
  const app = buildApp(testConfig(database.path, overrides));
  await app.ready();

  /** `as`: a user's name, a raw token, or null for no Authorization header. */
  const call = async (
    method: "GET" | "POST" | "DELETE",
    url: string,
    { as = "alice", body }: { as?: string | null; body?: object } = {},
  ): Promise<ApiResponse> => {
    const token = as === null ? undefined : (tokens[as] ?? as);
    const response = await app.inject({
      method,
      url,
      payload: body,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    return {
      status: response.statusCode,
      headers: response.headers,
      body: response.body ? JSON.parse(response.body) : null,
    };
  };

  const waitForEnd = async (id: string, as = "alice"): Promise<Crawl> => {
    for (let i = 0; i < 300; i++) {
      const { body } = await call("GET", `/api/crawls/${id}`, { as });
      if (!["queued", "running"].includes(body.status)) return body as Crawl;
      await sleep(50);
    }
    throw new Error(`crawl ${id} did not finish`);
  };

  const close = async () => {
    await app.close();
    database.remove();
  };

  return { app, tokens, call, waitForEnd, close, databasePath: database.path };
}
