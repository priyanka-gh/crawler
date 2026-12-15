import type { FastifyInstance, FastifyRequest } from "fastify";
import { GuestKeys, RateLimiter } from "./guests.ts";
import type { User, UserStore } from "./store.ts";

declare module "fastify" {
  interface FastifyRequest {
    user: User | null;
  }
}

/** API paths anyone may call without signing in. */
const PUBLIC_PATHS = new Set(["/api/health", "/api/guest"]);

/** Shared crawls are readable by anyone with the link. */
const isPublic = (path: string) =>
  PUBLIC_PATHS.has(path) || path.startsWith("/api/shared/");

const HOUR_MS = 60 * 60 * 1000;

export interface AuthOptions {
  /** Hand out guest keys to anyone who asks. */
  guestAccess: boolean;
  /** Signs guest keys. */
  secret: string;
  guestKeysPerIpPerHour: number;
}

/**
 * Every /api request except the public ones must carry
 * `Authorization: Bearer <token>`: a token given to an active user, or a guest
 * key when guest access is on.
 */
export function registerAuth(
  app: FastifyInstance,
  users: UserStore,
  options: AuthOptions,
) {
  const guests = options.guestAccess ? new GuestKeys(options.secret) : null;
  // Best effort: behind a proxy the IP is only as good as TRUST_PROXY makes it.
  const guestLimiter = new RateLimiter(options.guestKeysPerIpPerHour, HOUR_MS);

  const findUser = async (token: string): Promise<User | undefined> => {
    const user = await users.findByToken(token);
    if (user || !guests) return user;
    const guestId = guests.verify(token);
    return guestId ? users.ensureGuest(guestId, token) : undefined;
  };

  app.decorateRequest("user", null);

  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0];
    if (!path.startsWith("/api/") || isPublic(path)) return;

    const match = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "");
    const user = match ? await findUser(match[1]) : undefined;
    if (!user) {
      return reply
        .code(401)
        .header("www-authenticate", "Bearer")
        .send({
          error: "Unauthorized",
          message: match
            ? "This access token isn't valid. It may have been revoked or replaced."
            : "Sign in with an access token to use the API.",
        });
    }
    request.user = user;
  });

  app.get("/api/me", async (request) => {
    const user = currentUser(request);
    return { name: user.guest ? "Guest" : user.name, guest: user.guest };
  });

  app.post("/api/guest", async (request, reply) => {
    if (!guests) {
      return reply.code(404).send({
        error: "Not Found",
        message:
          "Guest access is off on this server. Sign in with an access token.",
      });
    }
    if (!guestLimiter.allow(request.ip)) {
      return reply.code(429).send({
        error: "Too Many Requests",
        message:
          "Too many guest keys from your network this hour. Try again later.",
      });
    }
    return reply.code(201).send({ token: guests.issue() });
  });
}

/** The signed-in user; only call from routes behind the auth hook. */
export function currentUser(request: FastifyRequest): User {
  if (!request.user) throw new Error("Route is missing authentication");
  return request.user;
}
