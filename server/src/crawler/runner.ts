import type { FastifyBaseLogger } from "fastify";
import type { CrawlerConfig } from "../config.ts";
import type { CrawlStore } from "../crawls/store.ts";
import type { Crawl } from "../crawls/types.ts";
import { runCrawl } from "./engine.ts";
import { describeError } from "./errors.ts";

const CANCELLED = "cancelled";
const SHUTDOWN = "shutdown";

interface ActiveCrawl {
  controller: AbortController;
  done: Promise<void>;
}

/** Runs crawls in the background and records their status in the store. */
export class CrawlRunner {
  private readonly active = new Map<string, ActiveCrawl>();
  private readonly store: CrawlStore;
  private readonly config: CrawlerConfig;
  private readonly log: FastifyBaseLogger;

  constructor(
    store: CrawlStore,
    config: CrawlerConfig,
    log: FastifyBaseLogger,
  ) {
    this.store = store;
    this.config = config;
    this.log = log;
  }

  /** Marks the crawl running, then runs it in the background. */
  async start(crawl: Crawl): Promise<void> {
    const controller = new AbortController();
    await this.store.update(crawl.id, {
      status: "running",
      startedAt: new Date().toISOString(),
    });
    const done = this.run(crawl, controller.signal).finally(() =>
      this.active.delete(crawl.id),
    );
    this.active.set(crawl.id, { controller, done });
  }

  /** Returns false when the crawl isn't running. */
  cancel(id: string): boolean {
    const crawl = this.active.get(id);
    if (!crawl) return false;
    crawl.controller.abort(CANCELLED);
    return true;
  }

  /** Stops every crawl and waits for them to record their final status. */
  async stopAll(): Promise<void> {
    const crawls = [...this.active.values()];
    for (const crawl of crawls) crawl.controller.abort(SHUTDOWN);
    await Promise.all(crawls.map((crawl) => crawl.done));
  }

  private async run(crawl: Crawl, signal: AbortSignal): Promise<void> {
    const log = this.log.child({ crawlId: crawl.id });
    log.info({ settings: crawl.settings }, "crawl started");

    const finish = async (
      status: "completed" | "cancelled" | "failed",
      error: string | null = null,
    ) => {
      try {
        await this.store.update(crawl.id, {
          status,
          error,
          finishedAt: new Date().toISOString(),
        });
      } catch (storeError) {
        // Nothing more to do; it'll show as interrupted after a restart.
        log.error({ err: storeError }, "couldn't record the crawl's end");
      }
      log.info({ status, error }, "crawl finished");
    };

    try {
      await runCrawl(
        crawl.settings,
        {
          config: this.config,
          onResult: async (result) => {
            try {
              await this.store.addResult(crawl.id, result);
            } catch (error) {
              throw new Error("Couldn't save results to the database", {
                cause: error,
              });
            }
            log.debug({ url: result.url, status: result.statusCode }, "page");
          },
        },
        signal,
      );
      if (signal.reason === CANCELLED) await finish("cancelled");
      else if (signal.reason === SHUTDOWN) {
        await finish("failed", "Server shut down");
      } else await finish("completed");
    } catch (error) {
      log.error({ err: error }, "crawl crashed");
      await finish("failed", describeError(error));
    }
  }
}
