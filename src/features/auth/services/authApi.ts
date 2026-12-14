import { apiRequest } from "@/lib/api";

/** Who a token belongs to. Without `token`, checks the saved one. */
export function fetchMe(
  token?: string,
  signal?: AbortSignal,
): Promise<{ name: string }> {
  return apiRequest<{ name: string }>("/api/me", { token, signal });
}
