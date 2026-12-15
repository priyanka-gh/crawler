import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startFixtureSite, type FixtureSite } from "./helpers/fixtureSite.ts";
import { startTestApp } from "./helpers/testApp.ts";

let site: FixtureSite;
beforeAll(async () => {
  site = await startFixtureSite();
});
afterAll(() => site.close());

let open: Awaited<ReturnType<typeof startTestApp>>[] = [];
async function newApp(overrides?: Parameters<typeof startTestApp>[0]) {
  const app = await startTestApp(overrides);
  open.push(app);
  return app;
}
afterEach(async () => {
  await Promise.all(open.map((app) => app.close()));
  open = [];
});

describe("share links", () => {
  it("lets the owner share a crawl read-only with anyone, and turn it off", async () => {
    const { call, waitForEnd } = await newApp();
    const created = await call("POST", "/api/crawls", {
      body: { startUrls: [`${site.base}/b`], maxDepth: 0, delayMs: 0 },
    });
    expect(created.body.shareId).toBeNull();
    await waitForEnd(created.body.id);
    const id = created.body.id as string;

    // Only the owner can share it.
    expect(
      (await call("POST", `/api/crawls/${id}/share`, { as: "bob" })).status,
    ).toBe(404);
    const shared = await call("POST", `/api/crawls/${id}/share`);
    expect(shared.status).toBe(200);
    const shareId = shared.body.shareId as string;
    expect(shareId).toMatch(/^[\w-]{22}$/);
    // Sharing again keeps the same link.
    expect((await call("POST", `/api/crawls/${id}/share`)).body.shareId).toBe(
      shareId,
    );

    // Anyone can read it without signing in.
    const view = await call("GET", `/api/shared/${shareId}`, { as: null });
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({
      id,
      status: "completed",
      pagesCrawled: 1,
    });
    const results = await call("GET", `/api/shared/${shareId}/results`, {
      as: null,
    });
    expect(results.body.items[0].fields.title).toBe("Page B");
    // ...but can't change it.
    expect(
      (await call("POST", `/api/crawls/${id}/cancel`, { as: null })).status,
    ).toBe(401);

    // Turning sharing off breaks the link.
    expect(
      (await call("DELETE", `/api/crawls/${id}/share`, { as: "bob" })).status,
    ).toBe(404);
    const off = await call("DELETE", `/api/crawls/${id}/share`);
    expect(off.body.shareId).toBeNull();
    const gone = await call("GET", `/api/shared/${shareId}`, { as: null });
    expect(gone.status).toBe(404);
    expect(gone.body.message).toMatch(/turned off/);
    expect(
      (await call("GET", `/api/shared/${shareId}/results`, { as: null }))
        .status,
    ).toBe(404);

    // Sharing again makes a new link; the old one stays dead.
    const again = (await call("POST", `/api/crawls/${id}/share`)).body.shareId;
    expect(again).not.toBe(shareId);
    expect(
      (await call("GET", `/api/shared/${again}`, { as: null })).status,
    ).toBe(200);
  });

  it("doesn't find crawls by made-up links", async () => {
    const { call } = await newApp();
    expect((await call("GET", "/api/shared/nope", { as: null })).status).toBe(
      404,
    );
    expect(
      (await call("GET", `/api/shared/${"x".repeat(65)}`, { as: null })).status,
    ).toBe(400);
  });
});

describe("guest access", () => {
  it("is off unless turned on", async () => {
    const { call } = await newApp();
    const response = await call("POST", "/api/guest", { as: null });
    expect(response.status).toBe(404);
    expect(response.body.message).toMatch(/Guest access is off/);
  });

  it("gives anyone a working key whose crawls are private to it", async () => {
    const { call, waitForEnd } = await newApp({ guestAccess: true });
    const first = await call("POST", "/api/guest", { as: null });
    expect(first.status).toBe(201);
    const guest = first.body.token as string;
    expect(guest).toMatch(/^crw_g\./);

    expect((await call("GET", "/api/me", { as: guest })).body).toEqual({
      name: "Guest",
      guest: true,
    });

    const started = await call("POST", "/api/crawls", {
      as: guest,
      body: { startUrls: [`${site.base}/`], maxDepth: 0, delayMs: 0 },
    });
    expect(started.status).toBe(201);
    expect((await waitForEnd(started.body.id, guest)).status).toBe("completed");

    const other = (await call("POST", "/api/guest", { as: null })).body.token;
    expect(
      (await call("GET", `/api/crawls/${started.body.id}`, { as: other }))
        .status,
    ).toBe(404);
    expect((await call("GET", "/api/crawls", { as: other })).body).toEqual({
      items: [],
    });
    expect(
      (await call("GET", `/api/crawls/${started.body.id}`, { as: "alice" }))
        .status,
    ).toBe(404);
  });

  it("refuses forged or altered keys", async () => {
    const { call } = await newApp({ guestAccess: true });
    const guest = (await call("POST", "/api/guest", { as: null })).body
      .token as string;
    const [prefix, id, signature] = guest.split(".");
    const altered = [
      `${prefix}.${id}.${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`,
      `${prefix}.${id.slice(0, -1)}${id.endsWith("A") ? "B" : "A"}.${signature}`,
      `${prefix}.${id}`,
      `${guest}.extra`,
      "crw_g.",
    ];
    for (const token of altered) {
      expect((await call("GET", "/api/me", { as: token })).status).toBe(401);
    }
  });

  it("limits how many keys one address can get", async () => {
    const { call } = await newApp({
      guestAccess: true,
      limits: { guestKeysPerIpPerHour: 2 },
    });
    expect((await call("POST", "/api/guest", { as: null })).status).toBe(201);
    expect((await call("POST", "/api/guest", { as: null })).status).toBe(201);
    const third = await call("POST", "/api/guest", { as: null });
    expect(third.status).toBe(429);
    expect(third.body.message).toMatch(/Too many guest keys/);
  });

  it("keeps keys working after the database is wiped", async () => {
    const before = await newApp({ guestAccess: true });
    const guest = (await before.call("POST", "/api/guest", { as: null })).body
      .token;
    const after = await newApp({ guestAccess: true }); // fresh database, same secret
    expect((await after.call("GET", "/api/me", { as: guest })).status).toBe(
      200,
    );
  });
});

describe("sign-in", () => {
  it("lets anyone check health", async () => {
    const { call } = await newApp();
    expect((await call("GET", "/api/health", { as: null })).status).toBe(200);
  });

  it("requires a valid token for everything else", async () => {
    const { call } = await newApp();
    const missing = await call("GET", "/api/crawls", { as: null });
    expect(missing.status).toBe(401);
    expect(missing.headers["www-authenticate"]).toBe("Bearer");
    expect(missing.body.message).toMatch(/Sign in/);

    const wrong = await call("GET", "/api/crawls", {
      as: "crw_not-a-real-token",
    });
    expect(wrong.status).toBe(401);
    expect(wrong.body.message).toMatch(/isn't valid/);

    // Unknown API paths don't reveal anything before sign-in either.
    expect((await call("GET", "/api/nope", { as: null })).status).toBe(401);
  });

  it("says who is signed in", async () => {
    const { call } = await newApp();
    expect((await call("GET", "/api/me")).body).toEqual({
      name: "alice",
      guest: false,
    });
    expect((await call("GET", "/api/me", { as: "bob" })).body).toEqual({
      name: "bob",
      guest: false,
    });
  });
});

describe("crawl ownership", () => {
  it("shows people only their own crawls", async () => {
    const { call, waitForEnd } = await newApp();
    const created = await call("POST", "/api/crawls", {
      body: { startUrls: [`${site.base}/b`], maxDepth: 0, delayMs: 0 },
    });
    expect(created.status).toBe(201);
    const id = created.body.id;
    await waitForEnd(id);

    expect((await call("GET", "/api/crawls")).body.items).toHaveLength(1);
    expect(
      (await call("GET", "/api/crawls", { as: "bob" })).body.items,
    ).toEqual([]);

    // Someone else's crawl looks exactly like one that doesn't exist.
    for (const [method, path] of [
      ["GET", `/api/crawls/${id}`],
      ["GET", `/api/crawls/${id}/results`],
      ["POST", `/api/crawls/${id}/cancel`],
    ] as const) {
      const response = await call(method, path, { as: "bob" });
      expect(response.status).toBe(404);
      expect(response.body.message).toBe(`No crawl with id ${id}`);
    }
  });
});

describe("starting crawls", () => {
  it("validates the request", async () => {
    const { call } = await newApp();
    const post = (body: object) => call("POST", "/api/crawls", { body });

    expect((await post({ startUrls: ["ftp://x"] })).status).toBe(400);
    expect((await post({ startUrls: [site.base], maxdepth: 1 })).status).toBe(
      400,
    );

    const fields = await post({
      startUrls: [site.base],
      fields: [
        { name: "a", selector: "h1" },
        { name: "a", selector: "div >>> [" },
      ],
    });
    expect(fields.body.message).toMatch(/Duplicate field name: a/);
    expect(fields.body.message).toMatch(/Invalid selector for a/);
  });

  it("applies defaults and normalises start URLs", async () => {
    const { call } = await newApp();
    const { body } = await call("POST", "/api/crawls", {
      body: {
        startUrls: [`${site.base}`, `${site.base}/#top`],
        delayMs: 0,
        maxDepth: 0,
      },
    });
    expect(body.settings).toMatchObject({
      startUrls: [`${site.base}/`],
      maxPages: 100,
      sameDomain: true,
      fields: [{ name: "title", selector: "title" }],
    });
  });

  it("refuses private and local start URLs when private networks are blocked", async () => {
    const { call } = await newApp({ allowPrivateNetworks: false });
    const response = await call("POST", "/api/crawls", {
      body: {
        startUrls: ["http://localhost:8080/", "http://169.254.169.254/"],
      },
    });
    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(
      /Private and local addresses can't be crawled: http:\/\/localhost:8080\/;.*169\.254\.169\.254/,
    );
  });

  it("caps the page limit", async () => {
    const { call } = await newApp({ limits: { maxPagesPerCrawl: 50 } });
    const tooMany = await call("POST", "/api/crawls", {
      body: { startUrls: [site.base], maxPages: 51 },
    });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.message).toBe(
      "The page limit can be at most 50 on this server",
    );
    const fine = await call("POST", "/api/crawls", {
      body: { startUrls: [site.base] },
    });
    expect(fine.body.settings.maxPages).toBe(50);
  });
});

describe("usage limits", () => {
  const slowCrawl = (startUrl: string) => ({
    startUrls: [startUrl],
    maxDepth: 10,
    maxPages: 50,
    delayMs: 5000,
  });

  it("limits how many crawls one person runs at once", async () => {
    const { call } = await newApp({ limits: { activeCrawlsPerUser: 1 } });
    expect(
      (
        await call("POST", "/api/crawls", {
          body: slowCrawl(`${site.base}/many/1`),
        })
      ).status,
    ).toBe(201);
    const second = await call("POST", "/api/crawls", {
      body: slowCrawl(`${site.base}/many/1`),
    });
    expect(second.status).toBe(429);
    expect(second.body.message).toMatch(/already have 1 crawls running/);
    // Other people aren't affected.
    expect(
      (
        await call("POST", "/api/crawls", {
          as: "bob",
          body: slowCrawl(`${site.base}/many/1`),
        })
      ).status,
    ).toBe(201);
  });

  it("limits crawls per person per day", async () => {
    const { call, waitForEnd } = await newApp({
      limits: { crawlsPerUserPerDay: 2 },
    });
    for (let i = 0; i < 2; i++) {
      const { body } = await call("POST", "/api/crawls", {
        body: { startUrls: [`${site.base}/b`], maxDepth: 0, delayMs: 0 },
      });
      await waitForEnd(body.id);
    }
    const third = await call("POST", "/api/crawls", {
      body: { startUrls: [`${site.base}/b`], maxDepth: 0 },
    });
    expect(third.status).toBe(429);
    expect(third.body.message).toMatch(/started 2 crawls in the last 24 hours/);
  });

  it("limits crawls running across everyone", async () => {
    const { call } = await newApp({ limits: { activeCrawlsTotal: 1 } });
    await call("POST", "/api/crawls", {
      body: slowCrawl(`${site.base}/many/1`),
    });
    const other = await call("POST", "/api/crawls", {
      as: "bob",
      body: slowCrawl(`${site.base}/many/1`),
    });
    expect(other.status).toBe(503);
    expect(other.body.message).toMatch(/server is busy/);
  });
});

describe("following a crawl", () => {
  it("pages through results and cancels a running crawl", async () => {
    const { call, waitForEnd } = await newApp();
    const { body: crawl } = await call("POST", "/api/crawls", {
      body: {
        startUrls: [`${site.base}/many/1`],
        maxDepth: 10,
        maxPages: 50,
        delayMs: 300,
      },
    });
    expect(crawl.status).toBe("running");

    await new Promise((resolve) => setTimeout(resolve, 1000));
    const cancel = await call("POST", `/api/crawls/${crawl.id}/cancel`);
    expect(cancel.status).toBe(202);
    const ended = await waitForEnd(crawl.id);
    expect(ended.status).toBe("cancelled");
    expect(ended.pagesCrawled).toBeGreaterThan(1);

    const again = await call("POST", `/api/crawls/${crawl.id}/cancel`);
    expect(again.status).toBe(409);

    const all = await call("GET", `/api/crawls/${crawl.id}/results?limit=1000`);
    const page = await call(
      "GET",
      `/api/crawls/${crawl.id}/results?offset=1&limit=1`,
    );
    expect(all.body.total).toBe(ended.pagesCrawled);
    expect(page.body.items).toEqual([all.body.items[1]]);
  });
});

describe("responses", () => {
  it("carry security headers", async () => {
    const { call } = await newApp();
    const { headers } = await call("GET", "/api/health", { as: null });
    expect(headers).toMatchObject({
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "x-frame-options": "DENY",
    });
    expect(headers["content-security-policy"]).toMatch(/default-src 'self'/);
  });
});
