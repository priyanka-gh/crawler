import { apiRequest } from "@/lib/api";

export interface Me {
  name: string;
  /** Using a guest key rather than a token they were given. */
  guest: boolean;
}

/** Who a token belongs to. Without `token`, checks the saved one. */
export function fetchMe(token?: string, signal?: AbortSignal): Promise<Me> {
  return apiRequest<Me>("/api/me", { token, signal });
}

/** A new guest key. Fails with 404 when the server has guest access off. */
export async function createGuestKey(): Promise<string> {
  const { token } = await apiRequest<{ token: string }>("/api/guest", {
    method: "POST",
  });
  return token;
}
