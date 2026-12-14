import { setTimeout as sleep } from "node:timers/promises";
import { TextDecoder } from "node:util";
import { fetch, type Response } from "undici";
import type { CrawlerConfig } from "../config.ts";
import {
  assertPublicHost,
  isBlockedError,
  openAgent,
  publicAgent,
} from "./network.ts";

export interface FetchedPage {
  finalUrl: string;
  status: number;
  contentType: string | null;
  /** Decoded body; null when the content type wasn't asked for. */
  body: string | null;
  truncated: boolean;
}

export interface FetchOptions extends CrawlerConfig {
  signal: AbortSignal;
  accept?: string;
  /** Read the body whatever its type (used for robots.txt). Otherwise only HTML is read. */
  readAnyBody?: boolean;
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;
const MAX_RETRY_WAIT_MS = 30_000;

export function isHtml(contentType: string | null): boolean {
  return /^(text\/html|application\/xhtml\+xml)\b/i.test(contentType ?? "");
}

/**
 * GETs a URL, following redirects, with a per-attempt timeout and retries
 * (with exponential backoff, honouring Retry-After) on timeouts, network
 * errors, 408, 429 and 5xx. Throws only when every attempt failed without a
 * response, when `signal` is aborted, or when the address is blocked.
 *
 * Unless `allowPrivateNetworks` is set, every hop must reach a public address:
 * literal IPs are checked here and resolved names at connect time.
 */
export async function fetchPage(
  url: string,
  options: FetchOptions,
): Promise<FetchedPage> {
  const { signal, retries } = options;

  for (let attempt = 0; ; attempt++) {
    const isLastAttempt = attempt >= retries;
    try {
      const { response, finalUrl } = await fetchFollowingRedirects(
        url,
        options,
        AbortSignal.any([
          signal,
          AbortSignal.timeout(options.requestTimeoutMs),
        ]),
      );

      if (RETRYABLE_STATUS.has(response.status) && !isLastAttempt) {
        await response.body?.cancel();
        await sleep(
          backoffMs(attempt, response.headers.get("retry-after")),
          undefined,
          { signal },
        );
        continue;
      }

      const contentType = response.headers.get("content-type");
      const wantBody = options.readAnyBody || isHtml(contentType);
      const { text, truncated } = wantBody
        ? await readBody(response, contentType, options.maxBodyBytes)
        : { text: null, truncated: false };
      if (!wantBody) await response.body?.cancel();

      return {
        finalUrl,
        status: response.status,
        contentType,
        body: text,
        truncated,
      };
    } catch (error) {
      if (signal.aborted || isLastAttempt || isBlockedError(error)) throw error;
      await sleep(backoffMs(attempt, null), undefined, { signal });
    }
  }
}

async function fetchFollowingRedirects(
  url: string,
  options: FetchOptions,
  signal: AbortSignal,
): Promise<{ response: Response; finalUrl: string }> {
  let current = url;
  for (let hop = 0; ; hop++) {
    const target = new URL(current);
    if (!options.allowPrivateNetworks) assertPublicHost(target);

    const response = await fetch(current, {
      redirect: "manual",
      dispatcher: options.allowPrivateNetworks ? openAgent : publicAgent,
      headers: {
        "user-agent": options.userAgent,
        accept:
          options.accept ?? "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
      },
      signal,
    });

    const location = response.headers.get("location");
    if (!REDIRECT_STATUS.has(response.status) || !location) {
      return { response, finalUrl: current };
    }
    await response.body?.cancel();
    if (hop >= MAX_REDIRECTS) {
      throw new Error(`More than ${MAX_REDIRECTS} redirects`);
    }
    const next = new URL(location, current);
    if (next.protocol !== "http:" && next.protocol !== "https:") {
      throw new Error(`Redirect to unsupported URL: ${next.protocol}`);
    }
    next.hash = "";
    current = next.href;
  }
}

function backoffMs(attempt: number, retryAfter: string | null): number {
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const ms = Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(ms) && ms >= 0) return Math.min(ms, MAX_RETRY_WAIT_MS);
  }
  return 1000 * 2 ** attempt + Math.random() * 250;
}

async function readBody(
  response: Response,
  contentType: string | null,
  maxBytes: number,
): Promise<{ text: string | null; truncated: boolean }> {
  if (!response.body) return { text: "", truncated: false };

  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > maxBytes) {
      chunks.push(value.subarray(0, maxBytes - size));
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
    size += value.byteLength;
  }

  return {
    text: decoderFor(contentType).decode(Buffer.concat(chunks)),
    truncated,
  };
}

function decoderFor(contentType: string | null): TextDecoder {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType ?? "")?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8");
  } catch {
    return new TextDecoder("utf-8");
  }
}
