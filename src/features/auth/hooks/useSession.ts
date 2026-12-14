import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ApiError, errorMessage, tokenStore } from "@/lib/api";
import { fetchMe } from "../services/authApi";

export type Session =
  | { status: "signed-out"; reason: "signed-out" | "token-rejected" | null }
  | { status: "checking" }
  | { status: "unreachable"; message: string }
  | { status: "signed-in"; name: string };

/**
 * Who is signed in. A saved token is checked with the server once per page
 * load; a token the server later rejects signs the person out everywhere.
 */
export function useSession() {
  const token = useSyncExternalStore(tokenStore.subscribe, tokenStore.get);
  const [verified, setVerified] = useState<{
    token: string;
    name: string;
  } | null>(null);
  const [failure, setFailure] = useState<{
    token: string;
    message: string;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const verifiedToken = verified?.token;

  useEffect(() => {
    if (!token || verifiedToken === token) return;
    const controller = new AbortController();
    fetchMe(undefined, controller.signal)
      .then((me) => setVerified({ token, name: me.name }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        // A 401 has already signed the person out; anything else is the network.
        if (error instanceof ApiError && error.status === 401) return;
        setFailure({ token, message: errorMessage(error) });
      });
    return () => controller.abort();
  }, [token, verifiedToken, attempt]);

  /** Checks a token with the server, then saves it. Throws if it's not valid. */
  const signIn = useCallback(async (candidate: string) => {
    const me = await fetchMe(candidate);
    setVerified({ token: candidate, name: me.name });
    tokenStore.set(candidate);
  }, []);

  const signOut = useCallback(() => {
    tokenStore.clear("signed-out");
    setVerified(null);
  }, []);

  const retry = useCallback(() => {
    setFailure(null);
    setAttempt((n) => n + 1);
  }, []);

  let session: Session;
  if (!token) {
    session = { status: "signed-out", reason: tokenStore.lastSignOutReason() };
  } else if (verified?.token === token) {
    session = { status: "signed-in", name: verified.name };
  } else if (failure?.token === token) {
    session = { status: "unreachable", message: failure.message };
  } else {
    session = { status: "checking" };
  }

  return { session, signIn, signOut, retry };
}
