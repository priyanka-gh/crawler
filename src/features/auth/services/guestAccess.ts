import { ApiError, errorMessage, tokenStore } from "@/lib/api";
import { createGuestKey } from "./authApi";

export type GuestState =
  | { status: "idle" }
  | { status: "creating" }
  /** The server doesn't hand out guest keys. */
  | { status: "unavailable" }
  | { status: "failed"; message: string };

/** Fresh guest keys asked for without the person doing anything, per page load. */
const MAX_AUTOMATIC = 2;

let state: GuestState = { status: "idle" };
let automaticCount = 0;
const listeners = new Set<() => void>();

function update(next: GuestState) {
  state = next;
  listeners.forEach((listener) => listener());
}

/** Getting a guest key, as an external store for useSyncExternalStore. */
export const guestAccess = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Whether a guest key may still be fetched without the person asking. */
  canStartAutomatically: () =>
    state.status === "idle" && automaticCount < MAX_AUTOMATIC,

  /** Signs in with this browser's guest key, asking the server for one if needed. */
  async start({ automatic = false } = {}) {
    if (state.status === "creating") return;
    if (automatic) {
      if (automaticCount >= MAX_AUTOMATIC) return;
      automaticCount += 1;
    }
    const saved = tokenStore.guestKey();
    if (saved) {
      tokenStore.setGuest(saved);
      return;
    }
    update({ status: "creating" });
    try {
      tokenStore.setGuest(await createGuestKey());
      update({ status: "idle" });
    } catch (error) {
      update(
        error instanceof ApiError && error.status === 404
          ? { status: "unavailable" }
          : { status: "failed", message: errorMessage(error) },
      );
    }
  },

  /** After a failure, lets the next start() try again. */
  reset() {
    if (state.status === "failed") update({ status: "idle" });
  },
};
