import type { FieldValue } from "../types";

export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** "example.com", or "example.com and 2 more" for several start URLs. */
export function crawlTitle(startUrls: string[]): string {
  const hosts = [...new Set(startUrls.map(hostOf))];
  return hosts.length > 1
    ? `${hosts[0]} and ${hosts.length - 1} more`
    : (hosts[0] ?? "Crawl");
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export function timeAgo(iso: string, now: number): string {
  const seconds = Math.round((Date.parse(iso) - now) / 1000);
  if (Math.abs(seconds) < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relative.format(hours, "hour");
  return relative.format(Math.round(hours / 24), "day");
}

export function duration(fromIso: string, to: number): string {
  const total = Math.max(0, Math.round((to - Date.parse(fromIso)) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes === 0) return `${seconds}s`;
  if (minutes < 60) return `${minutes}m ${seconds}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function fieldText(value: FieldValue): string {
  if (value === null) return "";
  return Array.isArray(value) ? value.join(", ") : value;
}

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}
