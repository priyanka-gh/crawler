import type { FastifyInstance, FastifyRequest } from "fastify";
import type { User, UserStore } from "./store.ts";

declare module "fastify" {
  interface FastifyRequest {
    user: User | null;
  }
}

/** API paths anyone may call without signing in. */
const PUBLIC_PATHS = new Set(["/api/health"]);

/**
 * Every /api request except the public ones must carry
 * `Authorization: Bearer <token>` for an active user.
 */
export function registerAuth(app: FastifyInstance, users: UserStore) {
  app.decorateRequest("user", null);

  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0];
    if (!path.startsWith("/api/") || PUBLIC_PATHS.has(path)) return;

    const match = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "");
    const user = match ? users.findByToken(match[1]) : undefined;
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

  app.get("/api/me", async (request) => ({ name: currentUser(request).name }));
}

/** The signed-in user; only call from routes behind the auth hook. */
export function currentUser(request: FastifyRequest): User {
  if (!request.user) throw new Error("Route is missing authentication");
  return request.user;
}
