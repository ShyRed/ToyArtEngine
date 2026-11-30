/**
 * `toyartNoGameServerPlugin` (M06 §13.3, S9): lets a browser Game served by Vite alone
 * (`deno task dev:vite`, `vite preview`) start without failed requests. Deno/Vite side only.
 *
 * @module
 */

import type { Plugin } from "vite";

/** The session-restore route of the Game server (M06 §9.7). */
export const SESSION_RESTORE_ROUTE = "/api/auth/refresh";

/** The parts of a Node request and response the middleware reads and writes. */
export interface NoGameServerRequest {
  readonly method?: string;
  readonly url?: string;
}

/** The response half of {@link NoGameServerRequest}. */
export interface NoGameServerResponse {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(): unknown;
}

/**
 * Answers `POST /api/auth/refresh` with 204, which is what a Game server answers when the browser
 * has no refresh cookie: there is no session. Every other request goes to `next`.
 */
export function answerWithoutGameServer(
  request: NoGameServerRequest,
  response: NoGameServerResponse,
  next: () => void,
): void {
  const path = (request.url ?? "").split("?")[0];
  if (request.method !== "POST" || path !== SESSION_RESTORE_ROUTE) {
    next();
    return;
  }
  response.statusCode = 204;
  response.setHeader("Cache-Control", "no-store");
  response.end();
}

/**
 * A Vite plugin for a Project's `vite.config.ts`: when Vite serves the page without a Game server,
 * the engine's session restore (M06 §13.3) finds "no session" (204) instead of a 404, so the page
 * logs no failed request and starts with its local settings. Signing in still needs the Game
 * server: other `/api/*` requests stay unanswered (TAE8001). Behind the DevHost's Dev Proxy the
 * server answers `/api/*` itself and this middleware is never reached.
 */
export function toyartNoGameServerPlugin(): Plugin {
  // Node's request and response types are not in scope under Deno; the middleware reads only these fields.
  const middleware = (request: unknown, response: unknown, next: () => void) =>
    answerWithoutGameServer(
      request as NoGameServerRequest,
      response as NoGameServerResponse,
      next,
    );
  return {
    name: "toyart-no-game-server",
    configureServer(server) {
      server.middlewares.use((request, response, next) =>
        middleware(request, response, () => next())
      );
    },
    configurePreviewServer(server) {
      server.middlewares.use((request, response, next) =>
        middleware(request, response, () => next())
      );
    },
  };
}
