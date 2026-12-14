import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { CrawlStore } from "../src/crawls/store.ts";
import { openDatabase } from "../src/db.ts";
import { UserStore } from "../src/users/store.ts";
import { startFixtureSite, type FixtureSite } from "./helpers/fixtureSite.ts";
import { addUsers, tempDatabase, testConfig } from "./helpers/testApp.ts";

describe("UserStore", () => {
  const users = new UserStore(openDatabase(":memory:"));

  it("issues tokens that identify their user, storing only a hash", () => {
    const { user, token } = users.add("carol");
    expect(token).toMatch(/^crw_[\w-]{43}$/);
    expect(users.findByToken(token)?.id).toBe(user.id);
    expect(users.findByToken("crw_wrong")).toBeUndefined();
    expect(users.findByToken("no-prefix")).toBeUndefined();
  });

  it("rejects duplicate names", () => {
    users.add("dana");
    expect(() => users.add("dana")).toThrow(/UNIQUE/);
  });

  it("rotating replaces the token; revoking disables it", () => {
    const { token: first } = users.add("erin");
    const second = users.rotate("erin");
    expect(second).not.toBeNull();
    expect(users.findByToken(first)).toBeUndefined();
    expect(users.findByToken(second!)?.name).toBe("erin");

    expect(users.revoke("erin")).toBe(true);
    expect(users.findByToken(second!)).toBeUndefined();
    expect(users.revoke("erin")).toBe(false);
    expect(users.rotate("nobody")).toBeNull();
  });
});

describe("persistence", () => {
  let site: FixtureSite;
  const database = tempDatabase();
  beforeAll(async () => {
    site = await startFixtureSite();
  });
  afterAll(async () => {
    await site.close();
    database.remove();
  });

  it("keeps crawls across restarts and fails ones that were interrupted", async () => {
    const { alice } = addUsers(database.path, "alice");
    const auth = { authorization: `Bearer ${alice}` };

    const first = buildApp(testConfig(database.path));
    const created = (
      await first.inject({
        method: "POST",
        url: "/api/crawls",
        headers: auth,
        payload: { startUrls: [`${site.base}/b`], maxDepth: 0, delayMs: 0 },
      })
    ).json();
    for (let i = 0; i < 100; i++) {
      const crawl = (
        await first.inject({ url: `/api/crawls/${created.id}`, headers: auth })
      ).json();
      if (crawl.status !== "running") break;
      await sleep(50);
    }
    await first.close();

    // Simulate a crash: a crawl left "running" in the database.
    const db = openDatabase(database.path);
    const owner = new UserStore(db).findByToken(alice)!;
    const crawls = new CrawlStore(db);
    const stuck = crawls.create(
      {
        startUrls: [site.base],
        maxDepth: 0,
        maxPages: 1,
        sameDomain: true,
        concurrency: 1,
        delayMs: 0,
        fields: [],
      },
      owner.id,
    );
    crawls.update(stuck.id, { status: "running" });
    db.close();

    const second = buildApp(testConfig(database.path));
    const list = (
      await second.inject({ url: "/api/crawls", headers: auth })
    ).json().items;
    const results = (
      await second.inject({
        url: `/api/crawls/${created.id}/results`,
        headers: auth,
      })
    ).json();
    expect(list.find((c: { id: string }) => c.id === created.id).status).toBe(
      "completed",
    );
    expect(results.items[0].fields.title).toBe("Page B");
    expect(list.find((c: { id: string }) => c.id === stuck.id)).toMatchObject({
      status: "failed",
      error: "Interrupted by a server restart",
    });

    // Shutting down mid-crawl records why it ended.
    const long = (
      await second.inject({
        method: "POST",
        url: "/api/crawls",
        headers: auth,
        payload: {
          startUrls: [`${site.base}/many/1`],
          maxDepth: 10,
          maxPages: 50,
          delayMs: 300,
        },
      })
    ).json();
    await sleep(400);
    await second.close();

    const check = openDatabase(database.path);
    expect(new CrawlStore(check).get(long.id)).toMatchObject({
      status: "failed",
      error: "Server shut down",
    });
    check.close();
  });
});
