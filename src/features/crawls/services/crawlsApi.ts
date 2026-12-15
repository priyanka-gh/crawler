import { apiRequest } from "@/lib/api";
import type { Crawl, CrawlRequest, ResultsPage } from "../types";

export { ApiError, errorMessage } from "@/lib/api";

const crawlPath = (id: string) => `/api/crawls/${encodeURIComponent(id)}`;

export async function listCrawls(signal?: AbortSignal): Promise<Crawl[]> {
  const { items } = await apiRequest<{ items: Crawl[] }>("/api/crawls", {
    signal,
  });
  return items;
}

export function getCrawl(id: string, signal?: AbortSignal): Promise<Crawl> {
  return apiRequest<Crawl>(crawlPath(id), { signal });
}

export function getResults(
  id: string,
  { offset, limit }: { offset: number; limit: number },
  signal?: AbortSignal,
): Promise<ResultsPage> {
  return apiRequest<ResultsPage>(
    `${crawlPath(id)}/results?offset=${offset}&limit=${limit}`,
    { signal },
  );
}

export function createCrawl(body: CrawlRequest): Promise<Crawl> {
  return apiRequest<Crawl>("/api/crawls", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function cancelCrawl(id: string): Promise<Crawl> {
  return apiRequest<Crawl>(`${crawlPath(id)}/cancel`, { method: "POST" });
}

/** Turns on a crawl's read-only public link (or returns the existing one). */
export function shareCrawl(id: string): Promise<Crawl> {
  return apiRequest<Crawl>(`${crawlPath(id)}/share`, { method: "POST" });
}

/** Turns the public link off; the old link stops working. */
export function unshareCrawl(id: string): Promise<Crawl> {
  return apiRequest<Crawl>(`${crawlPath(id)}/share`, { method: "DELETE" });
}

const sharedPath = (shareId: string) =>
  `/api/shared/${encodeURIComponent(shareId)}`;

// Shared crawls are public: no token is sent, so a stale one can't sign anyone out.

export function getSharedCrawl(
  shareId: string,
  signal?: AbortSignal,
): Promise<Crawl> {
  return apiRequest<Crawl>(sharedPath(shareId), { signal, token: "" });
}

export function getSharedResults(
  shareId: string,
  { offset, limit }: { offset: number; limit: number },
  signal?: AbortSignal,
): Promise<ResultsPage> {
  return apiRequest<ResultsPage>(
    `${sharedPath(shareId)}/results?offset=${offset}&limit=${limit}`,
    { signal, token: "" },
  );
}
