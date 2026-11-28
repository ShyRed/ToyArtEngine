/**
 * The dev-server half of the Vite content plugin (AST-09, M04 §10.9): serves the live manifest and
 * every file it lists under the URL prefix (404 for anything else under it, so `source/` and
 * sidecars are never served), and turns watcher events under the content root into one custom HMR
 * event per changed Asset. Written against a small host interface so it is tested without Vite.
 *
 * Deno/Vite side only.
 *
 * @module
 */

import { CONTENT_CHANGED_EVENT, type ContentChange } from "../src/dev/content_changes.ts";
import { MANIFEST_FILE_PATTERN } from "../src/manifest/manifest_rules.ts";
import {
  contentTypeOf,
  isNeverServed,
  joinPath,
  MANIFEST_FILE,
  relativeToRoot,
} from "./content_paths.ts";
import { createLiveContent, type LiveContent } from "./live_content.ts";

/** The request fields the middleware reads. */
export interface ContentRequest {
  readonly url?: string;
  readonly method?: string;
}

/** The response members the middleware uses. */
export interface ContentResponse {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(body?: string | Uint8Array): unknown;
}

/** A connect-style middleware. */
export type ContentMiddleware = (
  request: ContentRequest,
  response: ContentResponse,
  next: () => void,
) => void;

/** What the dev content server needs from Vite's dev server. */
export interface DevContentHost {
  /** Absolute content root ("/" separators). */
  readonly rootDir: string;
  /** URL prefix, normalized ("/content/"). */
  readonly base: string;
  /** Watch the root; `onFile` receives absolute paths of added, changed and removed files. */
  watch(onFile: (file: string) => void): void;
  /** Send one custom HMR payload (`server.ws.send`). */
  send(payload: { type: "custom"; event: string; data: ContentChange }): void;
  /** Register a middleware (`server.middlewares.use`). */
  use(middleware: ContentMiddleware): void;
  warn(message: string): void;
}

/** Send a response with a body. */
function respond(
  response: ContentResponse,
  status: number,
  type: string,
  body: string | Uint8Array,
): void {
  response.statusCode = status;
  response.setHeader("Content-Type", type);
  response.setHeader("Cache-Control", "no-cache");
  response.end(body);
}

/** The middleware serving `live` under `base` from `rootDir`. */
export function contentMiddleware(
  live: LiveContent,
  ready: Promise<unknown>,
  rootDir: string,
  base: string,
): ContentMiddleware {
  return (request, response, next) => {
    const path = (request.url ?? "").split(/[?#]/)[0];
    if (!path.startsWith(base) || (request.method !== "GET" && request.method !== "HEAD")) {
      next();
      return;
    }
    const file = path.slice(base.length);
    const notListed = () =>
      respond(response, 404, "text/plain; charset=utf-8", `"${file}" is not in the Asset Manifest`);
    ready.then(async () => {
      if (file === MANIFEST_FILE) {
        respond(
          response,
          200,
          contentTypeOf(file),
          JSON.stringify(live.manifest(), null, 2) + "\n",
        );
        return;
      }
      if (!MANIFEST_FILE_PATTERN.test(file) || isNeverServed(file) || !live.serves(file)) {
        notListed();
        return;
      }
      try {
        respond(response, 200, contentTypeOf(file), await Deno.readFile(joinPath(rootDir, file)));
      } catch {
        notListed();
      }
    }).catch(() => notListed());
  };
}

/**
 * Attach the dev content server: first scan, middleware, watcher. Returns the live content and the
 * promise of the first scan (requests wait for it).
 */
export function attachDevContent(
  host: DevContentHost,
): { readonly live: LiveContent; readonly ready: Promise<unknown> } {
  const live = createLiveContent(host.rootDir);
  live.onWarning = (message) => host.warn(`[toyart-content] ${message}`);
  live.onChanges = (changes) => {
    for (const change of changes) {
      host.send({ type: "custom", event: CONTENT_CHANGED_EVENT, data: change });
    }
  };
  const ready = live.refresh().catch((error) => {
    host.warn(`[toyart-content] first content scan failed: ${String(error)}`);
  });
  host.use(contentMiddleware(live, ready, host.rootDir, host.base));
  host.watch((file) => {
    const relative = relativeToRoot(host.rootDir, file);
    if (relative !== null) live.fileChanged(relative);
  });
  return { live, ready };
}
