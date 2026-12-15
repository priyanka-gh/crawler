import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyServerOptions } from "fastify";
import { resolve } from "node:path";
import { loadConfig, type ServerConfig } from "./config.ts";
import { CrawlRunner } from "./crawler/runner.ts";
import { registerCrawlRoutes } from "./crawls/routes.ts";
import { CrawlStore } from "./crawls/store.ts";
import { connectDatabase, prepareDatabase } from "./db.ts";
import { registerAuth } from "./users/auth.ts";
import { UserStore } from "./users/store.ts";

/**
 * Same-origin only. Styles and fonts come from the built bundle; scraped
 * content is rendered as text, so no inline script or style is ever needed.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export function buildApp(
  config: ServerConfig = loadConfig(),
  options: FastifyServerOptions = {},
) {
  const app = Fastify({
    // Reject unknown body keys (a typo like "maxdepth") instead of silently dropping them.
    ajv: { customOptions: { removeAdditional: false } },
    trustProxy: config.trustProxy,
    ...options,
  });

  const db = connectDatabase(config.databasePath, config.databaseAuthToken);
  const users = new UserStore(db);
  const store = new CrawlStore(db);
  const runner = new CrawlRunner(store, config.crawler, app.log);

  // Runs before the server accepts any request.
  app.addHook("onReady", async () => {
    try {
      await prepareDatabase(db, config.databasePath);
    } catch (error) {
      // Never log the address in full: a URL could carry credentials.
      const where = /^[a-z]+:\/\//i.test(config.databasePath)
        ? new URL(config.databasePath).host
        : config.databasePath;
      throw new Error(
        `Couldn't open the database at ${where}. Check DATABASE_URL and DATABASE_AUTH_TOKEN. ${String(error)}`,
        { cause: error },
      );
    }
    if (config.users) {
      await users.syncFrom(config.users);
      app.log.info(
        { count: config.users.length },
        "sign-in list loaded from CRAWLER_USERS",
      );
    }
    const interrupted = await store.failInterrupted();
    if (interrupted > 0) {
      app.log.warn(
        { count: interrupted },
        "marked interrupted crawls as failed",
      );
    }
  });
  if (config.crawler.allowPrivateNetworks) {
    app.log.warn(
      "CRAWLER_ALLOW_PRIVATE_NETWORKS is on: crawls can reach local and internal addresses. Never use this on a public server.",
    );
  }

  app.addHook("onSend", async (_request, reply) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    reply.header("x-frame-options", "DENY");
    reply.header("content-security-policy", CONTENT_SECURITY_POLICY);
  });

  app.get("/api/health", async () => ({ status: "ok" }));
  registerAuth(app, users, {
    guestAccess: config.guestAccess,
    secret: config.secret,
    guestKeysPerIpPerHour: config.limits.guestKeysPerIpPerHour,
  });
  registerCrawlRoutes(app, {
    store,
    runner,
    limits: config.limits,
    crawler: config.crawler,
  });

  if (config.staticDir) {
    app.register(fastifyStatic, {
      root: resolve(config.staticDir),
      wildcard: false,
      setHeaders: (res, path) => {
        // Hashed bundle files never change; index.html must always be fresh.
        res.header(
          "cache-control",
          path.includes("/assets/")
            ? "public, max-age=31536000, immutable"
            : "no-cache",
        );
      },
    });
  }

  app.setNotFoundHandler((request, reply) => {
    const isPageRequest =
      request.method === "GET" && !request.url.startsWith("/api/");
    // Client-side routes such as /crawls/:id all load the app's index.html.
    if (config.staticDir && isPageRequest) {
      return reply.header("cache-control", "no-cache").sendFile("index.html");
    }
    return reply
      .code(404)
      .send({ error: "Not Found", message: `No route for ${request.url}` });
  });

  app.addHook("onClose", async () => {
    await runner.stopAll();
    db.close();
  });

  return app;
}
