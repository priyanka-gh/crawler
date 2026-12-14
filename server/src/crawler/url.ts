/**
 * Resolves `input` against `base` and returns a canonical http(s) URL, or null
 * for anything that isn't crawlable (mailto:, javascript:, malformed, …).
 *
 * The URL parser already lowercases the host, drops default ports and resolves
 * `.` and `..`; on top of that the fragment and any credentials are removed.
 */
export function normalizeUrl(
  input: string,
  base?: string | URL,
): string | null {
  let url: URL;
  try {
    url = new URL(input.trim(), base);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.hash = "";
  url.username = "";
  url.password = "";
  if (!url.search) url.search = ""; // drops a bare trailing "?"
  return url.href;
}

/** Treats `www.example.com` and `example.com` as the same site. */
export function siteKey(hostname: string): string {
  return hostname.replace(/^www\./, "");
}
