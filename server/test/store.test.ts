import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { CrawlStore } from "../src/crawls/store.ts";
import { openDatabase } from "../src/db.ts";
import { parseUsers } from "../src/config.ts";
import { hashToken, newToken, UserStore } from "../src/users/store.ts";
import { startFixtureSite, type FixtureSite } from "./helpers/fixtureSite.ts";
import { addUsers, tempDatabase, testConfig } from "./helpers/testApp.ts";

describe("UserStore", () => {
  let users: UserStore;
  beforeAll(async () => {
    users = new UserStore(await openDatabase(":memory:"));
  });

  it("issues tokens that identify their user, storing only a hash", async () => {
    const { user, token } = await users.add("carol");
    expect(token).toMatch(/^crw_[\w-]{43}$/);
    expect((await users.findByToken(token))?.id).toBe(user.id);
    expect(await users.findByToken("crw_wrong")).toBeUndefined();
    expect(await users.findByToken("no-prefix")).toBeUndefined();
  });

  it("rejects duplicate names", async () => {
    await users.add("dana");
    await expect(users.add("dana")).rejects.toThrow(/UNIQUE/);
  });

  it("rotating replaces the token; revoking disables it", async () => {
    const { token: first } = await users.add("erin");
    const second = await users.rotate("erin");
    expect(second).not.toBeNull();
    expect(await users.findByToken(first)).toBeUndefined();
    expect((await users.findByToken(second!))?.name).toBe("erin");

    expect(await users.revoke("erin")).toBe(true);
    expect(await users.findByToken(second!)).toBeUndefined();
    expect(await users.revoke("erin")).toBe(false);
    expect(await users.rotate("nobody")).toBeNull();
  });
});

describe("sign-in list from CRAWLER_USERS", () => {
  it("parses name:hash pairs and rejects anything else", () => {
    const hash = "a".repeat(64);
    expect(parseUsers(undefined)).toBeNull();
    expect(parseUsers("  ")).toBeNull();
    expect(parseUsers(` ann : ${hash.toUpperCase()} ,`)).toEqual([
      { name: "ann", tokenHash: hash },
    ]);
    expect(() => parseUsers("ann")).toThrow(/name:hash/);
    expect(() => parseUsers("ann:crw_rawtoken")).toThrow(/64-character/);
    expect(() => parseUsers(`ann:${hash},ann:${"b".repeat(64)}`)).toThrow(
      /twice/,
    );
    expect(() => parseUsers(`ann:${hash},bo:${hash}`)).toThrow(/same token/);
  });

  it("makes the list the complete set of people who can sign in", async () => {
    const users = new UserStore(await openDatabase(":memory:"));
    const { token: local } = await users.add("local");
    const ann = newToken();
    const bo = newToken();

    await users.syncFrom([
      { name: "ann", tokenHash: hashToken(ann) },
      { name: "bo", tokenHash: hashToken(bo) },
    ]);
    expect((await users.findByToken(ann))?.name).toBe("ann");
    expect((await users.findByToken(bo))?.name).toBe("bo");
    expect(await users.findByToken(local)).toBeUndefined();

    // A new token for ann, bo removed, and bo's old token handed to cy.
    const ann2 = newToken();
    await users.syncFrom([
      { name: "ann", tokenHash: hashToken(ann2) },
      { name: "cy", tokenHash: hashToken(bo) },
    ]);
    expect(await users.findByToken(ann)).toBeUndefined();
    expect((await users.findByToken(ann2))?.name).toBe("ann");
    expect((await users.findByToken(bo))?.name).toBe("cy");
    expect(
      (await users.list()).find((user) => user.name === "bo")?.revokedAt,
    ).not.toBeNull();

    // Guests aren't on the list, and syncing leaves them alone.
    const guest = await users.ensureGuest("abc", "crw_g.abc.sig");
    expect(guest).toMatchObject({ name: "guest-abc", guest: true });
    await users.syncFrom([{ name: "ann", tokenHash: hashToken(ann2) }]);
    expect((await users.findByToken("crw_g.abc.sig"))?.id).toBe(guest.id);
    expect((await users.ensureGuest("abc", "crw_g.abc.sig")).id).toBe(guest.id);

    // Listing someone again re-enables them.
    await users.syncFrom([{ name: "bo", tokenHash: hashToken(bo) }]);
    expect((await users.findByToken(bo))?.name).toBe("bo");
  });

  it("lets listed people sign in to a server with an empty database", async () => {
    const db = tempDatabase();
    const token = newToken();
    const app = buildApp({
      ...testConfig(db.path),
      users: [{ name: "ann", tokenHash: hashToken(token) }],
    });
    try {
      const me = await app.inject({
        url: "/api/me",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(me.statusCode).toBe(200);
      expect(me.json().name).toBe("ann");
    } finally {
      await app.close();
      db.remove();
    }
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
    const { alice } = await addUsers(database.path, "alice");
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
    const db = await openDatabase(database.path);
    const owner = (await new UserStore(db).findByToken(alice))!;
    const crawls = new CrawlStore(db);
    const stuck = await crawls.create(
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
    await crawls.update(stuck.id, { status: "running" });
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

    const check = await openDatabase(database.path);
    expect(await new CrawlStore(check).get(long.id)).toMatchObject({
      status: "failed",
      error: "Server shut down",
    });
    check.close();
  });
});
