import Fastify, { type FastifyServerOptions } from "fastify";
import { loadConfig, type ServerConfig } from "./config.ts";
import { CrawlRunner } from "./crawler/runner.ts";
import { registerCrawlRoutes } from "./crawls/routes.ts";
import { CrawlStore } from "./crawls/store.ts";

export function buildApp(
  config: ServerConfig = loadConfig(),
  options: FastifyServerOptions = {},
) {
  const app = Fastify({
    // Reject unknown body keys (a typo like "maxdepth") instead of silently dropping them.
    ajv: { customOptions: { removeAdditional: false } },
    ...options,
  });
  const store = new CrawlStore(config.databasePath);
  const runner = new CrawlRunner(store, config.crawler, app.log);

  const interrupted = store.failInterrupted();
  if (interrupted > 0) {
    app.log.warn({ count: interrupted }, "marked interrupted crawls as failed");
  }

  app.get("/api/health", async () => ({ status: "ok" }));
  registerCrawlRoutes(app, store, runner);

  app.addHook("onClose", async () => {
    await runner.stopAll();
    store.close();
  });

  return app;
}
