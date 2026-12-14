import type { FieldValue, PageResult } from "../types";

const BASE_COLUMNS = [
  "url",
  "final_url",
  "depth",
  "status_code",
  "content_type",
  "fetched_at",
  "error",
] as const;

/**
 * CSV with one row per page and one column per extracted field. Fields with
 * several values put each on its own line inside the cell.
 */
export function toCsv(results: PageResult[], fieldNames: string[]): string {
  const header = [...BASE_COLUMNS, ...fieldNames];
  const rows = results.map((result) => [
    result.url,
    result.finalUrl,
    result.depth,
    result.statusCode,
    result.contentType,
    result.fetchedAt,
    result.error,
    ...fieldNames.map((name) => result.fields[name] ?? null),
  ]);
  // A byte-order mark makes Excel read the file as UTF-8.
  return (
    "﻿" +
    [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")
  );
}

function csvCell(value: FieldValue | number): string {
  if (value === null) return "";
  let text = Array.isArray(value) ? value.join("\n") : String(value);
  // Scraped text is untrusted: stop spreadsheets from running it as a formula.
  // Plain numbers such as -5 are safe and stay as they are.
  if (/^[=+\-@\t\r]/.test(text) && !/^[+-]?\d+(\.\d+)?$/.test(text)) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toJson(results: PageResult[]): string {
  return JSON.stringify(results, null, 2);
}

export function downloadFile(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
