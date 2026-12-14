/**
 * The one way the app talks to the server: adds the signed-in user's access
 * token, turns error responses into ApiError, and signs out when the server
 * rejects the token.
 */

const API_BASE = import.meta.env.VITE_API_URL ?? "";
const TOKEN_KEY = "crawler.accessToken";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const UNREACHABLE =
  "Can't reach the crawler server. Check it's running, then try again.";

// ---------------------------------------------------------------- the token

type SignOutReason = "signed-out" | "token-rejected";
let signOutReason: SignOutReason | null = null;
const listeners = new Set<() => void>();

function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null; // storage blocked: behave as signed out
  }
}

/** The saved token, kept in this browser until sign-out. */
export const tokenStore = {
  get: readToken,
  /** Why the last sign-out happened, so the sign-in page can explain it. */
  lastSignOutReason: () => signOutReason,
  set(token: string) {
    localStorage.setItem(TOKEN_KEY, token);
    signOutReason = null;
    listeners.forEach((listener) => listener());
  },
  clear(reason: SignOutReason) {
    localStorage.removeItem(TOKEN_KEY);
    signOutReason = reason;
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    // Signing in or out in another tab applies here too.
    const onStorage = (event: StorageEvent) => {
      if (event.key === TOKEN_KEY) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  },
};

// ---------------------------------------------------------------- requests

export interface ApiRequestInit extends RequestInit {
  /** Use this token instead of the saved one (to check a token before saving it). */
  token?: string;
}

export async function apiRequest<T>(
  path: string,
  { token, ...init }: ApiRequestInit = {},
): Promise<T> {
  const bearer = token ?? readToken();
  const headers: Record<string, string> = {};
  if (init.body) headers["content-type"] = "application/json";
  if (bearer) headers.authorization = `Bearer ${bearer}`;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiError(0, UNREACHABLE);
  }

  const body: unknown = await response.json().catch(() => null);
  if (response.ok) return body as T;

  const message =
    body && typeof body === "object" && "message" in body
      ? String(body.message)
      : null;
  if (response.status === 401 && token === undefined && bearer) {
    // The saved token stopped working (revoked or replaced): sign out.
    tokenStore.clear("token-rejected");
  }
  // The dev proxy answers 5xx with no JSON when the server is down.
  if (!message && response.status >= 500) throw new ApiError(0, UNREACHABLE);
  throw new ApiError(
    response.status,
    message ?? `Request failed with status ${response.status}`,
  );
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
