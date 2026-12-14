import Fastify, { type FastifyServerOptions } from "fastify";
import { registerCrawlRoutes } from "./crawls/routes.ts";
import { CrawlStore } from "./crawls/store.ts";

export function buildApp(options: FastifyServerOptions = {}) {
  const app = Fastify(options);
  const store = new CrawlStore();

  app.get("/api/health", async () => ({ status: "ok" }));
  registerCrawlRoutes(app, store);

  return app;
}
