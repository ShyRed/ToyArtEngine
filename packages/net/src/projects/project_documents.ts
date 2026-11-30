/**
 * The Project documents API (M08 §12.1 over the M06 routes `/api/projects/{projectId}/documents`):
 * list, read, create, update and delete Level, Prefab, Animation Graph and data documents with
 * Revision checks (`If-Match`, `If-None-Match: *`). A stale Revision is an answer, not an error, so
 * the editor can show its conflict dialog.
 *
 * @module
 */

import { isToyArtError } from "@toyart/core";
import type { NetHttp } from "../net_types.ts";

/** One Project Document in a listing. */
export interface ProjectDocumentInfo {
  readonly id: string;
  readonly type: string;
  readonly revision: string;
  readonly source: "files" | "database" | "base";
}

/** A document as stored. */
export interface FetchedDocument {
  readonly id: string;
  readonly revision: string;
  /** Canonical JSON text, exactly as stored. */
  readonly text: string;
}

/** The answer of a write: the new Revision, or a conflict with the current one. */
export type PutResult =
  | { readonly ok: true; readonly revision: string }
  | { readonly ok: false; readonly conflict: true; readonly currentRevision: string };

/** One stored Revision of a document. */
export interface DocumentRevisionInfo {
  readonly revision: string;
  readonly authorId: string | null;
  readonly createdAt: string;
  readonly contentHash: string;
  readonly deleted: boolean;
}

/** The documents of one Project on the Game server. */
export interface ProjectDocumentsClient {
  /** Documents whose id starts with `prefix` ("level."), sorted by id; every document without one. */
  list(prefix?: string): Promise<readonly ProjectDocumentInfo[]>;
  /** null when the document does not exist (404 TAE8807). */
  get(id: string): Promise<FetchedDocument | null>;
  /** Creates (If-None-Match: *) when revision is null, otherwise updates (If-Match). A 409 resolves to a conflict. */
  put(id: string, text: string, revision: string | null): Promise<PutResult>;
  /** Deletes the document at `revision` (If-Match); success has `revision: ""` (nothing is stored). A 409 resolves to a conflict. */
  delete(id: string, revision: string): Promise<PutResult>;
  /** Stored Revisions, newest first; TAE8002 (404 TAE8807) for an unknown document. */
  history(id: string): Promise<{
    readonly source: "git" | "database";
    readonly revisions: readonly DocumentRevisionInfo[];
  }>;
}

/** The server's code of a stale Revision (409). */
const REVISION_CONFLICT = "TAE8805";
/** The server's code of a missing document (404). */
const DOCUMENT_NOT_FOUND = "TAE8807";

/** The documents route of a Project. */
export function projectDocumentsPath(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/documents`;
}

/** Creates the documents client of `projectId` over authenticated HTTP. Other problems throw TAE8002. */
export function createProjectDocumentsClient(
  http: NetHttp,
  projectId: string,
): ProjectDocumentsClient {
  const base = projectDocumentsPath(projectId);
  const pathOf = (id: string) => `${base}/${encodeURIComponent(id)}`;
  return {
    async list(prefix?: string) {
      const query = prefix === undefined || prefix === ""
        ? ""
        : `?prefix=${encodeURIComponent(prefix)}`;
      const answer = await http.request<{ documents: ProjectDocumentInfo[] }>(
        "GET",
        base + query,
      );
      return answer.body?.documents ?? [];
    },
    async get(id: string) {
      try {
        const answer = await http.request<unknown>("GET", pathOf(id));
        return { id, revision: unquote(answer.headers.get("ETag")), text: answer.text };
      } catch (error) {
        if (problemCode(error) === DOCUMENT_NOT_FOUND) return null;
        throw error;
      }
    },
    async put(id: string, text: string, revision: string | null) {
      const precondition: Record<string, string> = revision === null
        ? { "If-None-Match": "*" }
        : { "If-Match": quote(revision) };
      return await write(async () => {
        const answer = await http.request<{ revision: string }>("PUT", pathOf(id), {
          body: text,
          headers: { "Content-Type": "application/json", ...precondition },
        });
        return answer.body?.revision ?? unquote(answer.headers.get("ETag"));
      });
    },
    async delete(id: string, revision: string) {
      return await write(async () => {
        await http.request("DELETE", pathOf(id), { headers: { "If-Match": quote(revision) } });
        return "";
      });
    },
    async history(id: string) {
      const answer = await http.request<{
        source: "git" | "database";
        revisions: DocumentRevisionInfo[];
      }>("GET", `${pathOf(id)}/history`);
      return answer.body ?? { source: "database", revisions: [] };
    },
  };
}

/** Runs a write; a 409 TAE8805 becomes a conflict with the current Revision. */
async function write(send: () => Promise<string>): Promise<PutResult> {
  try {
    return { ok: true, revision: await send() };
  } catch (error) {
    if (problemCode(error) !== REVISION_CONFLICT || !isToyArtError(error)) throw error;
    const current = error.problems.find((problem) => problem.path === "currentRevision");
    return { ok: false, conflict: true, currentRevision: current?.message ?? "" };
  }
}

/** The server code of a TAE8002 problem answer, or undefined. */
function problemCode(error: unknown): string | undefined {
  return isToyArtError(error, "TAE8002") ? String(error.details.code) : undefined;
}

/** `"r1"` for an ETag header. */
function quote(revision: string): string {
  return `"${revision}"`;
}

/** The Revision inside an ETag header (`"r1"` or `W/"r1"`), "" without one. */
function unquote(tag: string | null): string {
  if (tag === null) return "";
  return tag.replace(/^W\//, "").replace(/^"(.*)"$/, "$1");
}
