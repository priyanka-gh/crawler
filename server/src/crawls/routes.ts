import type { FastifyInstance } from "fastify";
import { checkSelector } from "../crawler/extract.ts";
import type { CrawlRunner } from "../crawler/runner.ts";
import { normalizeUrl } from "../crawler/url.ts";
import type { CrawlStore } from "./store.ts";
import type { CrawlRequest, CrawlSettings, FieldRule } from "./types.ts";

export const DEFAULTS = {
  maxDepth: 2,
  maxPages: 100,
  sameDomain: true,
  concurrency: 4,
  delayMs: 1000,
  fields: [{ name: "title", selector: "title" }] as FieldRule[],
};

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
      sameDomain: { type: "boolean" },
      concurrency: { type: "integer", minimum: 1, maximum: 10 },
      delayMs: { type: "integer", minimum: 0, maximum: 60000 },
      fields: {
        type: "array",
        maxItems: 50,
        items: {
          type: "object",
          required: ["name", "selector"],
          additionalProperties: false,
          properties: {
            name: { type: "string", pattern: "^[A-Za-z_][A-Za-z0-9_-]{0,63}$" },
            // Kept short: cheerio's selector parser can overflow on deeply nested input.
            selector: { type: "string", minLength: 1, maxLength: 500 },
            attribute: { type: "string", minLength: 1, maxLength: 100 },
            multiple: { type: "boolean" },
          },
        },
      },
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

const resultsSchema = {
  ...idParamsSchema,
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      offset: { type: "integer", minimum: 0, default: 0 },
      limit: { type: "integer", minimum: 1, maximum: 1000, default: 100 },
    },
  },
} as const;

/** Turns a request body into settings, or returns the problems with it. */
function toSettings(
  body: CrawlRequest,
): { settings: CrawlSettings } | { problems: string[] } {
  const problems: string[] = [];

  const startUrls: string[] = [];
  for (const raw of body.startUrls) {
    const url = normalizeUrl(raw);
    if (url && /^https?:\/\//i.test(raw.trim())) startUrls.push(url);
    else problems.push(`Not an absolute http(s) URL: ${raw}`);
  }

  const fields = body.fields ?? DEFAULTS.fields;
  const names = new Set<string>();
  for (const field of fields) {
    if (names.has(field.name))
      problems.push(`Duplicate field name: ${field.name}`);
    names.add(field.name);
    const selectorError = checkSelector(field.selector);
    if (selectorError) {
      problems.push(`Invalid selector for ${field.name}: ${selectorError}`);
    }
  }

  if (problems.length > 0) return { problems };
  return {
    settings: {
      startUrls: [...new Set(startUrls)],
      maxDepth: body.maxDepth ?? DEFAULTS.maxDepth,
      maxPages: body.maxPages ?? DEFAULTS.maxPages,
      sameDomain: body.sameDomain ?? DEFAULTS.sameDomain,
      concurrency: body.concurrency ?? DEFAULTS.concurrency,
      delayMs: body.delayMs ?? DEFAULTS.delayMs,
      fields,
    },
  };
}

export function registerCrawlRoutes(
  app: FastifyInstance,
  store: CrawlStore,
  runner: CrawlRunner,
) {
  app.post<{ Body: CrawlRequest }>(
    "/api/crawls",
    { schema: createCrawlSchema },
    async (request, reply) => {
      const parsed = toSettings(request.body);
      if ("problems" in parsed) {
        return reply.code(400).send({
          error: "Bad Request",
          message: parsed.problems.join("; "),
        });
      }
      const crawl = store.create(parsed.settings);
      runner.start(crawl);
      return reply.code(201).send(store.get(crawl.id));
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

  app.post<{ Params: { id: string } }>(
    "/api/crawls/:id/cancel",
    { schema: idParamsSchema },
    async (request, reply) => {
      const crawl = store.get(request.params.id);
      if (!crawl) return reply.code(404).send(notFound(request.params.id));
      if (!runner.cancel(crawl.id)) {
        return reply.code(409).send({
          error: "Conflict",
          message: `Crawl is ${crawl.status}, not running`,
        });
      }
      // The status changes to "cancelled" once in-flight requests stop.
      return reply.code(202).send(store.get(crawl.id));
    },
  );

  app.get<{
    Params: { id: string };
    Querystring: { offset: number; limit: number };
  }>(
    "/api/crawls/:id/results",
    { schema: resultsSchema },
    async (request, reply) => {
      const { id } = request.params;
      if (!store.get(id)) return reply.code(404).send(notFound(id));
      const { offset, limit } = request.query;
      return { ...store.getResults(id, { offset, limit }), offset, limit };
    },
  );
}

function notFound(id: string) {
  return { error: "Not Found", message: `No crawl with id ${id}` };
}
