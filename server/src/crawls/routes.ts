import type { FastifyInstance } from "fastify";
import type { CrawlStore } from "./store.ts";
import type { CrawlRequest } from "./types.ts";

export const DEFAULT_MAX_DEPTH = 2;
export const DEFAULT_MAX_PAGES = 100;

const createCrawlSchema = {
  body: {
    type: "object",
    required: ["startUrls"],
    additionalProperties: false,
    properties: {
      startUrls: {
        type: "array",
        minItems: 1,
        maxItems: 50,
        items: { type: "string", minLength: 1, maxLength: 2048 },
      },
      maxDepth: { type: "integer", minimum: 0, maximum: 10 },
      maxPages: { type: "integer", minimum: 1, maximum: 10000 },
    },
  },
} as const;

const idParamsSchema = {
  params: {
    type: "object",
    required: ["id"],
    properties: { id: { type: "string" } },
  },
} as const;

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

export function registerCrawlRoutes(app: FastifyInstance, store: CrawlStore) {
  app.post<{ Body: CrawlRequest }>(
    "/api/crawls",
    { schema: createCrawlSchema },
    async (request, reply) => {
      const { startUrls, maxDepth, maxPages } = request.body;

      const invalid = startUrls.filter((url) => !isHttpUrl(url));
      if (invalid.length > 0) {
        return reply.code(400).send({
          error: "Bad Request",
          message: `Start URLs must be absolute http(s) URLs: ${invalid.join(", ")}`,
        });
      }

      const crawl = store.create({
        startUrls: [...new Set(startUrls.map((url) => new URL(url).href))],
        maxDepth: maxDepth ?? DEFAULT_MAX_DEPTH,
        maxPages: maxPages ?? DEFAULT_MAX_PAGES,
      });
      // Phase 2: hand the crawl to the engine here.
      return reply.code(201).send(crawl);
    },
  );

  app.get("/api/crawls", async () => ({ items: store.list() }));

  app.get<{ Params: { id: string } }>(
    "/api/crawls/:id",
    { schema: idParamsSchema },
    async (request, reply) => {
      const crawl = store.get(request.params.id);
      if (!crawl) return reply.code(404).send(notFound(request.params.id));
      return crawl;
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/crawls/:id/results",
    { schema: idParamsSchema },
    async (request, reply) => {
      const results = store.getResults(request.params.id);
      if (!results) return reply.code(404).send(notFound(request.params.id));
      return { items: results };
    },
  );
}

function notFound(id: string) {
  return { error: "Not Found", message: `No crawl with id ${id}` };
}
