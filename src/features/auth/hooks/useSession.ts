import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ApiError, errorMessage, tokenStore } from "@/lib/api";
import { fetchMe } from "../services/authApi";
import { guestAccess } from "../services/guestAccess";

export type Session =
  | {
      status: "signed-out";
      reason: "signed-out" | "token-rejected" | null;
      /** False once the server has said it doesn't hand out guest keys. */
      guestAvailable: boolean;
    }
  | { status: "checking" }
  | { status: "unreachable"; message: string }
  | { status: "signed-in"; name: string; guest: boolean };

/**
 * Who is signed in. Someone with no token becomes a guest automatically when
 * the server allows it; otherwise they see the sign-in form. A saved token is
 * checked with the server once per page load, and a token the server later
 * rejects signs the person out everywhere.
 */
export function useSession() {
  const token = useSyncExternalStore(tokenStore.subscribe, tokenStore.get);
  const reason = token ? null : tokenStore.lastSignOutReason();
  const [verified, setVerified] = useState<{
    token: string;
    name: string;
    guest: boolean;
  } | null>(null);
  const [failure, setFailure] = useState<{
    token: string;
    message: string;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const guest = useSyncExternalStore(guestAccess.subscribe, guestAccess.get);
  const verifiedToken = verified?.token;

  useEffect(() => {
    if (!token || verifiedToken === token) return;
    const controller = new AbortController();
    fetchMe(undefined, controller.signal)
      .then((me) => setVerified({ token, ...me }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        // A 401 has already signed the person out; anything else is the network.
        if (error instanceof ApiError && error.status === 401) return;
        setFailure({ token, message: errorMessage(error) });
      });
    return () => controller.abort();
  }, [token, verifiedToken, attempt]);

  const continueAsGuest = useCallback(() => guestAccess.start(), []);

  // No token and nobody chose to sign out: carry on as a guest.
  const automatic =
    !token &&
    (reason === null || reason === "guest-rejected") &&
    guestAccess.canStartAutomatically();
  useEffect(() => {
    if (automatic) void guestAccess.start({ automatic: true });
  }, [automatic]);

  /** Checks a token with the server, then saves it. Throws if it's not valid. */
  const signIn = useCallback(async (candidate: string) => {
    const me = await fetchMe(candidate);
    setVerified({ token: candidate, ...me });
    tokenStore.set(candidate);
  }, []);

  /** Leaves guest mode or signs out of a token, showing the sign-in form. */
  const signOut = useCallback(() => {
    tokenStore.clear("signed-out");
    setVerified(null);
  }, []);

  const retry = useCallback(() => {
    setFailure(null);
    setAttempt((n) => n + 1);
    if (guest.status === "failed") {
      guestAccess.reset();
      void guestAccess.start();
    }
  }, [guest.status]);

  let session: Session;
  if (token && verified?.token === token) {
    session = {
      status: "signed-in",
      name: verified.name,
      guest: verified.guest,
    };
  } else if (token && failure?.token === token) {
    session = { status: "unreachable", message: failure.message };
  } else if (token || automatic || guest.status === "creating") {
    session = { status: "checking" };
  } else if (guest.status === "failed") {
    session = { status: "unreachable", message: guest.message };
  } else {
    session = {
      status: "signed-out",
      reason: reason === "guest-rejected" ? null : reason,
      guestAvailable: guest.status !== "unavailable",
    };
  }

  return { session, signIn, signOut, retry, continueAsGuest };
}
