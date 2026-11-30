/**
 * The Project routes of the fake Game server (`fake_server.ts`, M08 §12.1): documents with
 * in-memory Revisions `r<n>` (If-Match / If-None-Match, 409 TAE8805 with `currentRevision`, 404
 * TAE8807, 428 TAE8813), uploads (list, upload, delete, 409 TAE8812, 404 TAE8811), the uploads
 * manifest (ETag, 304) and blobs. Every Project id is accepted; every signed-in Account may write.
 *
 * Tests only.
 *
 * @module
 */

import { problem } from "./fake_routes.ts";
import type { FakeRequest } from "./fake_server.ts";

/** One stored document. */
interface FakeDocument {
  text: string | null;
  revision: string;
  readonly history: {
    revision: string;
    authorId: string | null;
    createdAt: string;
    contentHash: string;
    deleted: boolean;
  }[];
}

/** One stored upload. */
interface FakeUpload {
  readonly info: Record<string, unknown> & { id: string; sha256: string; mediaType: string };
  readonly bytes: Uint8Array;
}

/** The documents and uploads of every Project. */
export interface FakeProjectState {
  readonly documents: Map<string, Map<string, FakeDocument>>;
  readonly uploads: Map<string, Map<string, FakeUpload>>;
  revisions: number;
}

/** An empty Project state. */
export function createFakeProjectState(): FakeProjectState {
  return { documents: new Map(), uploads: new Map(), revisions: 0 };
}

/** Stores (text) or deletes (null) a document under a new Revision `r<n>`; returns the Revision. */
export function storeDocument(
  state: FakeProjectState,
  projectId: string,
  id: string,
  text: string | null,
  accountId: string | null = null,
): string {
  const documents = mapOf(state.documents, projectId);
  const revision = `r${++state.revisions}`;
  const document = documents.get(id) ?? { text: null, revision, history: [] };
  document.text = text;
  document.revision = revision;
  document.history.push({
    revision,
    authorId: accountId,
    createdAt: new Date().toISOString(),
    contentHash: `sha256-fake-${revision}`,
    deleted: text === null,
  });
  documents.set(id, document);
  return revision;
}

/** Upload formats by extension: kind and media type. */
const FORMATS: Readonly<Record<string, { kind: "texture" | "mesh"; mediaType: string }>> = {
  png: { kind: "texture", mediaType: "image/png" },
  jpg: { kind: "texture", mediaType: "image/jpeg" },
  jpeg: { kind: "texture", mediaType: "image/jpeg" },
  webp: { kind: "texture", mediaType: "image/webp" },
  ktx2: { kind: "texture", mediaType: "image/ktx2" },
  glb: { kind: "mesh", mediaType: "model/gltf-binary" },
  gltf: { kind: "mesh", mediaType: "model/gltf+json" },
};

/** Texture `meta.format` by media type. */
const TEXTURE_FORMATS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/ktx2": "ktx2-uastc",
};

const PROJECT_ROUTE = /^\/api\/projects\/([^/]+)\/(documents|assets|blobs)(?:\/(.+))?$/;

/** True when the fake answers `path` with these routes. */
export function isProjectRoute(path: string): boolean {
  return PROJECT_ROUTE.test(path);
}

/** Answers one Project request for a signed-in Account. */
export async function projectRoute(
  state: FakeProjectState,
  request: FakeRequest,
  accountId: string,
): Promise<Response> {
  const match = PROJECT_ROUTE.exec(request.path)!;
  const projectId = decodeURIComponent(match[1]);
  const rest = match[3] === undefined ? undefined : decodeURIComponent(match[3]);
  if (match[2] === "documents") return documentRoute(state, request, projectId, rest, accountId);
  if (match[2] === "blobs") return blobRoute(state, projectId, rest ?? "");
  return await assetRoute(state, request, projectId, rest);
}

function documentRoute(
  state: FakeProjectState,
  request: FakeRequest,
  projectId: string,
  rest: string | undefined,
  accountId: string,
): Response {
  const documents = mapOf(state.documents, projectId);
  if (rest === undefined) {
    if (request.method !== "GET") return problem(405, "TAE8505");
    const prefix = new URL(request.url).searchParams.get("prefix") ?? "";
    const listed = [...documents.entries()]
      .filter(([id, document]) => document.text !== null && id.startsWith(prefix))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([id, document]) => ({
        id,
        type: typeOf(document.text!),
        revision: document.revision,
        source: "database",
      }));
    return json(200, { documents: listed });
  }
  const historyRoute = rest.endsWith("/history");
  const id = historyRoute ? rest.slice(0, -"/history".length) : rest;
  const stored = documents.get(id);
  const live = stored !== undefined && stored.text !== null ? stored : undefined;
  if (historyRoute) {
    if (stored === undefined) return problem(404, "TAE8807");
    return json(200, { source: "database", revisions: [...stored.history].reverse() });
  }
  switch (request.method) {
    case "GET":
      if (live === undefined) return problem(404, "TAE8807");
      if (unquote(request.headers["if-none-match"]) === live.revision) {
        return new Response(null, { status: 304, headers: { ETag: `"${live.revision}"` } });
      }
      return new Response(live.text, {
        headers: { "Content-Type": "application/json; charset=utf-8", ETag: `"${live.revision}"` },
      });
    case "PUT":
    case "DELETE": {
      const ifMatch = unquote(request.headers["if-match"]);
      const create = request.method === "PUT" && request.headers["if-none-match"] === "*";
      if (ifMatch === null && !create) return problem(428, "TAE8813");
      if (create && live !== undefined) return conflict(live.revision);
      if (!create && live === undefined) return problem(404, "TAE8807");
      if (!create && live!.revision !== ifMatch) return conflict(live!.revision);
      const text = request.method === "PUT" ? request.body ?? "" : null;
      if (text !== null && typeOf(text) === "") {
        return problem(422, "TAE8806", [{ path: "", message: "not a Data Document" }]);
      }
      const revision = storeDocument(state, projectId, id, text, accountId);
      if (text === null) return new Response(null, { status: 204 });
      return json(create ? 201 : 200, { id, revision }, { ETag: `"${revision}"` });
    }
    default:
      return problem(405, "TAE8505");
  }
}

async function assetRoute(
  state: FakeProjectState,
  request: FakeRequest,
  projectId: string,
  rest: string | undefined,
): Promise<Response> {
  const uploads = mapOf(state.uploads, projectId);
  const sorted = () => [...uploads.values()].sort((a, b) => (a.info.id < b.info.id ? -1 : 1));
  if (rest === "manifest" && request.method === "GET") {
    const assets: Record<string, unknown> = {};
    for (const upload of sorted()) assets[upload.info.id] = manifestEntry(upload);
    const text = JSON.stringify({ type: "assetManifest", formatVersion: 1, importer: 0, assets });
    const tag = `"sha256-${await sha256(new TextEncoder().encode(text))}"`;
    if (request.headers["if-none-match"] === tag) {
      return new Response(null, { status: 304, headers: { ETag: tag } });
    }
    return new Response(text, { headers: { "Content-Type": "application/json", ETag: tag } });
  }
  if (rest === undefined && request.method === "GET") {
    return json(200, { assets: sorted().map((upload) => upload.info) });
  }
  if (rest === undefined && request.method === "POST") {
    const fileName = request.headers["x-toyart-file-name"] ?? "";
    const extension = fileName.slice(fileName.lastIndexOf(".") + 1);
    const format = FORMATS[extension];
    if (fileName === "" || fileName !== fileName.toLowerCase()) return problem(400, "TAE8814");
    if (format === undefined) return problem(415, "TAE8802");
    const stem = fileName.slice(0, fileName.lastIndexOf(".")).replace(/[^a-z0-9]+/g, "-");
    const id = request.headers["x-toyart-asset-id"] ?? `${format.kind}.${stem}`;
    if (uploads.has(id)) return problem(409, "TAE8812");
    const bytes = request.bytes ?? new Uint8Array();
    const info = {
      id,
      kind: format.kind,
      mediaType: format.mediaType,
      fileName,
      sha256: await sha256(bytes),
      size: bytes.byteLength,
      createdAt: new Date().toISOString(),
    };
    uploads.set(id, { info, bytes });
    return json(201, info);
  }
  if (rest !== undefined && request.method === "DELETE") {
    if (!uploads.delete(rest)) return problem(404, "TAE8811");
    return new Response(null, { status: 204 });
  }
  return problem(404, "TAE8505");
}

function blobRoute(state: FakeProjectState, projectId: string, name: string): Response {
  const hex = name.startsWith("sha256-") ? name.slice(7) : "";
  const upload = [...mapOf(state.uploads, projectId).values()].find((u) => u.info.sha256 === hex);
  if (upload === undefined) return problem(404, "TAE8811");
  return new Response(upload.bytes.slice().buffer, {
    headers: { "Content-Type": upload.info.mediaType },
  });
}

/** The manifest entry of an upload (the server's shape, M08 §14.2). */
function manifestEntry(upload: FakeUpload): Record<string, unknown> {
  const info = upload.info;
  const format = TEXTURE_FORMATS[info.mediaType];
  return {
    type: info.kind,
    file: `blobs/sha256-${info.sha256}`,
    hash: `sha256-${info.sha256}`,
    size: info.size,
    deps: [],
    ...(format === undefined ? {} : {
      meta: { width: 1, height: 1, colorSpace: "srgb", mipmaps: true, format },
    }),
  };
}

/** 409 TAE8805 with the current Revision as the problem `currentRevision`. */
function conflict(revision: string): Response {
  return problem(409, "TAE8805", [{ path: "currentRevision", message: revision }]);
}

/** A JSON answer. */
function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

/** The document's envelope `type`, or "" when the text is not a Data Document. */
function typeOf(text: string): string {
  try {
    const value = JSON.parse(text);
    return typeof value?.type === "string" ? value.type : "";
  } catch {
    return "";
  }
}

/** The value inside `"…"` (or W/"…"), or null without a header. */
function unquote(header: string | undefined): string | null {
  if (header === undefined) return null;
  return header.replace(/^W\//, "").replace(/^"(.*)"$/, "$1");
}

/** Lower-case hex SHA-256. */
async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The inner map of `key`, created on first use. */
function mapOf<V>(outer: Map<string, Map<string, V>>, key: string): Map<string, V> {
  let inner = outer.get(key);
  if (inner === undefined) {
    inner = new Map();
    outer.set(key, inner);
  }
  return inner;
}
