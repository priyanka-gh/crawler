import type { FastifyInstance } from "fastify";
import { randomBytes } from "node:crypto";
import type { CrawlerConfig, Limits } from "../config.ts";
import { checkSelector } from "../crawler/extract.ts";
import { assertPublicHost } from "../crawler/network.ts";
import type { CrawlRunner } from "../crawler/runner.ts";
import { normalizeUrl } from "../crawler/url.ts";
import { currentUser } from "../users/auth.ts";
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

const shareParamsSchema = {
  params: {
    type: "object",
    required: ["shareId"],
    properties: { shareId: { type: "string", maxLength: 64 } },
  },
} as const;

const pagingQuerystring = {
  type: "object",
  additionalProperties: false,
  properties: {
    offset: { type: "integer", minimum: 0, default: 0 },
    limit: { type: "integer", minimum: 1, maximum: 1000, default: 100 },
  },
} as const;

const sharedResultsSchema = {
  ...shareParamsSchema,
  querystring: pagingQuerystring,
} as const;

const resultsSchema = {
  ...idParamsSchema,
  querystring: pagingQuerystring,
} as const;

/** Turns a request body into settings, or returns the problems with it. */
interface Policy {
  maxPagesPerCrawl: number;
  allowPrivateNetworks: boolean;
}

function toSettings(
  body: CrawlRequest,
  policy: Policy,
): { settings: CrawlSettings } | { problems: string[] } {
  const problems: string[] = [];

  const startUrls: string[] = [];
  for (const raw of body.startUrls) {
    const url = normalizeUrl(raw);
    if (!url || !/^https?:\/\//i.test(raw.trim())) {
      problems.push(`Not an absolute http(s) URL: ${raw}`);
      continue;
    }
    if (!policy.allowPrivateNetworks) {
      try {
        assertPublicHost(new URL(url));
      } catch {
        problems.push(`Private and local addresses can't be crawled: ${raw}`);
        continue;
      }
    }
    startUrls.push(url);
  }

  if (body.maxPages !== undefined && body.maxPages > policy.maxPagesPerCrawl) {
    problems.push(
      `The page limit can be at most ${policy.maxPagesPerCrawl} on this server`,
    );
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
      maxPages:
        body.maxPages ?? Math.min(DEFAULTS.maxPages, policy.maxPagesPerCrawl),
      sameDomain: body.sameDomain ?? DEFAULTS.sameDomain,
      concurrency: body.concurrency ?? DEFAULTS.concurrency,
      delayMs: body.delayMs ?? DEFAULTS.delayMs,
      fields,
    },
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Why a user can't start another crawl right now, or null if they can. */
async function limitProblem(
  store: CrawlStore,
  limits: Limits,
  userId: string,
): Promise<{ code: number; message: string } | null> {
  const since = new Date(Date.now() - DAY_MS).toISOString();
  const { active, recent, activeTotal } = await store.usage(userId, since);
  if (active >= limits.activeCrawlsPerUser) {
    return {
      code: 429,
      message: `You already have ${active} crawls running, the most allowed at once. Stop one or wait for it to finish.`,
    };
  }
  if (recent >= limits.crawlsPerUserPerDay) {
    return {
      code: 429,
      message: `You've started ${limits.crawlsPerUserPerDay} crawls in the last 24 hours, the most allowed. Try again later.`,
    };
  }
  if (activeTotal >= limits.activeCrawlsTotal) {
    return {
      code: 503,
      message:
        "The server is busy with other people's crawls. Try again in a few minutes.",
    };
  }
  return null;
}

export function registerCrawlRoutes(
  app: FastifyInstance,
  {
    store,
    runner,
    limits,
    crawler,
  }: {
    store: CrawlStore;
    runner: CrawlRunner;
    limits: Limits;
    crawler: CrawlerConfig;
  },
) {
  // Starting a crawl checks the limits, then creates it. Running those one
  // request at a time stops two requests from both slipping under a limit.
  let starting: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T>(task: () => Promise<T>): Promise<T> => {
    const result = starting.then(task);
    starting = result.catch(() => undefined);
    return result;
  };

  const policy: Policy = {
    maxPagesPerCrawl: limits.maxPagesPerCrawl,
    allowPrivateNetworks: crawler.allowPrivateNetworks,
  };

  app.post<{ Body: CrawlRequest }>(
    "/api/crawls",
    { schema: createCrawlSchema },
    async (request, reply) => {
      const user = currentUser(request);
      const parsed = toSettings(request.body, policy);
      if ("problems" in parsed) {
        return reply.code(400).send({
          error: "Bad Request",
          message: parsed.problems.join("; "),
        });
      }
      const outcome = await oneAtATime(async () => {
        const limit = await limitProblem(store, limits, user.id);
        if (limit) return { started: false as const, limit };
        const crawl = await store.create(parsed.settings, user.id);
        await runner.start(crawl);
        return { started: true as const, crawl };
      });
      if (!outcome.started) {
        const { limit } = outcome;
        return reply.code(limit.code).send({
          error:
            limit.code === 429 ? "Too Many Requests" : "Service Unavailable",
          message: limit.message,
        });
      }
      return reply.code(201).send(await store.get(outcome.crawl.id));
    },
  );

  app.get("/api/crawls", async (request) => ({
    items: await store.list(currentUser(request).id),
  }));

  app.get<{ Params: { id: string } }>(
    "/api/crawls/:id",
    { schema: idParamsSchema },
    async (request, reply) => {
      const crawl = await store.get(request.params.id, currentUser(request).id);
      if (!crawl) return reply.code(404).send(notFound(request.params.id));
      return crawl;
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/crawls/:id/cancel",
    { schema: idParamsSchema },
    async (request, reply) => {
      const crawl = await store.get(request.params.id, currentUser(request).id);
      if (!crawl) return reply.code(404).send(notFound(request.params.id));
      if (!runner.cancel(crawl.id)) {
        return reply.code(409).send({
          error: "Conflict",
          message: `Crawl is ${crawl.status}, not running`,
        });
      }
      // The status changes to "cancelled" once in-flight requests stop.
      return reply.code(202).send(await store.get(crawl.id));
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
      if (!(await store.get(id, currentUser(request).id))) {
        return reply.code(404).send(notFound(id));
      }
      const { offset, limit } = request.query;
      return {
        ...(await store.getResults(id, { offset, limit })),
        offset,
        limit,
      };
    },
  );

  // Share links: the owner turns a read-only public link on or off.
  app.post<{ Params: { id: string } }>(
    "/api/crawls/:id/share",
    { schema: idParamsSchema },
    async (request, reply) => {
      const owner = currentUser(request).id;
      const crawl = await store.get(request.params.id, owner);
      if (!crawl) return reply.code(404).send(notFound(request.params.id));
      if (crawl.shareId) return crawl; // already shared: keep the same link
      // 128 random bits: share links can't be guessed.
      const shareId = randomBytes(16).toString("base64url");
      return store.setShareId(crawl.id, owner, shareId);
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/crawls/:id/share",
    { schema: idParamsSchema },
    async (request, reply) => {
      const crawl = await store.setShareId(
        request.params.id,
        currentUser(request).id,
        null,
      );
      if (!crawl) return reply.code(404).send(notFound(request.params.id));
      return crawl;
    },
  );

  // The public, read-only view of a shared crawl. No sign-in needed.
  app.get<{ Params: { shareId: string } }>(
    "/api/shared/:shareId",
    { schema: shareParamsSchema },
    async (request, reply) => {
      const crawl = await store.getShared(request.params.shareId);
      if (!crawl) return reply.code(404).send(shareNotFound());
      return crawl;
    },
  );

  app.get<{
    Params: { shareId: string };
    Querystring: { offset: number; limit: number };
  }>(
    "/api/shared/:shareId/results",
    { schema: sharedResultsSchema },
    async (request, reply) => {
      const crawl = await store.getShared(request.params.shareId);
      if (!crawl) return reply.code(404).send(shareNotFound());
      const { offset, limit } = request.query;
      return {
        ...(await store.getResults(crawl.id, { offset, limit })),
        offset,
        limit,
      };
    },
  );
}

function shareNotFound() {
  return {
    error: "Not Found",
    message:
      "This link doesn't lead to a shared crawl. It may have been turned off.",
  };
}

function notFound(id: string) {
  return { error: "Not Found", message: `No crawl with id ${id}` };
}
