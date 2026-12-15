import type { Client } from "@libsql/client";
import { describe, expect, it } from "vitest";
import { describeError } from "../src/crawler/errors.ts";
import { CrawlStore } from "../src/crawls/store.ts";
import type { PageResult } from "../src/crawls/types.ts";
import { isTransient, openDatabase, withRetries } from "../src/db.ts";
import { UserStore } from "../src/users/store.ts";

/** What fetch throws when a kept-alive connection was closed by the other side. */
function droppedConnection() {
  const socket = Object.assign(new Error("other side closed"), {
    code: "UND_ERR_SOCKET",
  });
  return new TypeError("fetch failed", { cause: socket });
}

/** A client whose execute fails `failures` times, then answers. */
function flakyClient(failures: number, error: () => unknown) {
  let calls = 0;
  const client = {
    execute: async () => {
      calls++;
      if (calls <= failures) throw error();
      return { rows: [], rowsAffected: 1 };
    },
    batch: async () => [],
    closed: false,
  } as unknown as Client;
  return { client, calls: () => calls };
}

describe("database retries", () => {
  it("recognises dropped connections anywhere in the cause chain", () => {
    expect(isTransient(droppedConnection())).toBe(true);
    expect(
      isTransient(new Error("wrapped", { cause: droppedConnection() })),
    ).toBe(true);
    expect(isTransient(new Error("SQLITE_CONSTRAINT: UNIQUE failed"))).toBe(
      false,
    );
  });

  it("retries a dropped connection until it works", async () => {
    const flaky = flakyClient(2, droppedConnection);
    const db = withRetries(flaky.client, [0, 0, 0]);
    await expect(db.execute("SELECT 1")).resolves.toMatchObject({
      rowsAffected: 1,
    });
    expect(flaky.calls()).toBe(3);
    expect(db.closed).toBe(false); // everything else passes through
  });

  it("gives up after the last retry, and never retries other errors", async () => {
    const down = flakyClient(99, droppedConnection);
    await expect(
      withRetries(down.client, [0, 0]).execute("SELECT 1"),
    ).rejects.toThrow("fetch failed");
    expect(down.calls()).toBe(3);

    const broken = flakyClient(99, () => new Error("no such table: nope"));
    await expect(
      withRetries(broken.client, [0, 0]).execute("SELECT 1"),
    ).rejects.toThrow("no such table");
    expect(broken.calls()).toBe(1);
  });

  it("describes a failed save by its underlying code", () => {
    const error = new Error("Couldn't save results to the database", {
      cause: droppedConnection(),
    });
    expect(describeError(error)).toBe(
      "Couldn't save results to the database: UND_ERR_SOCKET",
    );
  });
});

describe("saving results twice", () => {
  it("stores and counts a page once, so a retried save is harmless", async () => {
    const db = await openDatabase(":memory:");
    const { user } = await new UserStore(db).add("ann");
    const store = new CrawlStore(db);
    const crawl = await store.create(
      {
        startUrls: ["https://a.test/"],
        maxDepth: 0,
        maxPages: 5,
        sameDomain: true,
        concurrency: 1,
        delayMs: 0,
        fields: [],
      },
      user.id,
    );
    const page = (url: string): PageResult => ({
      url,
      finalUrl: url,
      depth: 0,
      statusCode: 200,
      contentType: "text/html",
      fetchedAt: new Date().toISOString(),
      fields: {},
      error: null,
    });

    await store.addResult(crawl.id, page("https://a.test/"));
    await store.addResult(crawl.id, page("https://a.test/")); // the retry
    await store.addResult(crawl.id, page("https://a.test/b"));

    expect((await store.get(crawl.id))?.pagesCrawled).toBe(2);
    const { items, total } = await store.getResults(crawl.id, {
      offset: 0,
      limit: 10,
    });
    expect(total).toBe(2);
    expect(items.map((item) => item.url)).toEqual([
      "https://a.test/",
      "https://a.test/b",
    ]);
    db.close();
  });
});
