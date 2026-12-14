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
