import type { HomeData } from "../types";

export async function fetchHome() {
  const response = await fetch("/api/home");
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }
  return (await response.json()) as HomeData;
}
