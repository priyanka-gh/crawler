import { randomUUID } from "node:crypto";
import type { Crawl, CrawlSettings, PageResult } from "./types.ts";

/**
 * In-memory storage for crawls and their results. Everything is lost on
 * restart; phase 2 replaces this with SQLite behind the same interface.
 */
export class CrawlStore {
  private crawls = new Map<string, Crawl>();
  private results = new Map<string, PageResult[]>();

  create(settings: CrawlSettings): Crawl {
    const crawl: Crawl = {
      id: randomUUID(),
      status: "queued",
      settings,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      pagesCrawled: 0,
      error: null,
    };
    this.crawls.set(crawl.id, crawl);
    this.results.set(crawl.id, []);
    return crawl;
  }

  list(): Crawl[] {
    return [...this.crawls.values()].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  get(id: string): Crawl | undefined {
    return this.crawls.get(id);
  }

  update(id: string, changes: Partial<Omit<Crawl, "id">>): Crawl | undefined {
    const crawl = this.crawls.get(id);
    if (!crawl) return undefined;
    const updated = { ...crawl, ...changes };
    this.crawls.set(id, updated);
    return updated;
  }

  addResult(id: string, result: PageResult): void {
    this.results.get(id)?.push(result);
  }

  getResults(id: string): PageResult[] | undefined {
    return this.results.get(id);
  }
}
