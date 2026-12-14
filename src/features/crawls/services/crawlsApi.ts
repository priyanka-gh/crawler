import type { Crawl, CrawlRequest, ResultsPage } from "../types";

const API_BASE = import.meta.env.VITE_API_URL ?? "";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const UNREACHABLE =
  "Can't reach the crawler server. Start it with npm run dev, then try again.";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: init.body ? { "content-type": "application/json" } : undefined,
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiError(0, UNREACHABLE);
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      body && typeof body === "object" && "message" in body
        ? String(body.message)
        : null;
    // The dev proxy answers 5xx with no JSON when the server is down.
    if (!message && response.status >= 500) throw new ApiError(0, UNREACHABLE);
    throw new ApiError(
      response.status,
      message ?? `Request failed with status ${response.status}`,
    );
  }
  return body as T;
}

const crawlPath = (id: string) => `/api/crawls/${encodeURIComponent(id)}`;

export async function listCrawls(signal?: AbortSignal): Promise<Crawl[]> {
  const { items } = await request<{ items: Crawl[] }>("/api/crawls", {
    signal,
  });
  return items;
}

export function getCrawl(id: string, signal?: AbortSignal): Promise<Crawl> {
  return request<Crawl>(crawlPath(id), { signal });
}

export function getResults(
  id: string,
  { offset, limit }: { offset: number; limit: number },
  signal?: AbortSignal,
): Promise<ResultsPage> {
  return request<ResultsPage>(
    `${crawlPath(id)}/results?offset=${offset}&limit=${limit}`,
    { signal },
  );
}

export function createCrawl(body: CrawlRequest): Promise<Crawl> {
  return request<Crawl>("/api/crawls", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function cancelCrawl(id: string): Promise<Crawl> {
  return request<Crawl>(`${crawlPath(id)}/cancel`, { method: "POST" });
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
