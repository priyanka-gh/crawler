import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const GUEST_PREFIX = "crw_g.";

/**
 * Guest keys let anyone use the crawler without being given a token. A key is
 * an id plus a signature made with the server's secret, so it stays valid
 * without being stored: on hosts that wipe the database, a visitor's key keeps
 * working (their old crawls are gone, but they stay signed in).
 */
export class GuestKeys {
  private readonly secret: string;

  constructor(secret: string) {
    this.secret = secret;
  }

  issue(): string {
    const id = randomBytes(16).toString("base64url");
    return `${GUEST_PREFIX}${id}.${this.sign(id)}`;
  }

  /** The guest id a key carries, or null if it isn't a genuine guest key. */
  verify(token: string): string | null {
    if (!token.startsWith(GUEST_PREFIX)) return null;
    const [id, signature, extra] = token.slice(GUEST_PREFIX.length).split(".");
    if (!id || !signature || extra !== undefined) return null;
    const expected = Buffer.from(this.sign(id));
    const given = Buffer.from(signature);
    if (given.length !== expected.length) return null;
    return timingSafeEqual(given, expected) ? id : null;
  }

  private sign(id: string): string {
    return createHmac("sha256", this.secret)
      .update(`guest:${id}`)
      .digest("base64url");
  }
}

/** Allows each key (an IP address, say) a number of events per time window. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly max: number;
  private readonly windowMs: number;

  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }

  /** Records an event for `key` and says whether it's within the limit. */
  allow(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter(
      (time) => now - time < this.windowMs,
    );
    if (recent.length >= this.max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    // Keep memory bounded: drop keys with nothing recent now and then.
    if (this.hits.size > 10_000) {
      for (const [other, times] of this.hits) {
        if (times.every((time) => now - time >= this.windowMs)) {
          this.hits.delete(other);
        }
      }
    }
    return true;
  }
}
