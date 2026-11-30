/**
 * Test support: an in-memory documents client with the M06 revision rules (revisions `r<n>`,
 * create only when absent, update and delete only at the current revision, a stale revision
 * answers a conflict with the current one). It mirrors the documents routes of
 * `@toyart/net`'s fake server so the editor's flows can be tested without HTTP.
 *
 * @module
 */

import type { FetchedDocument, ProjectDocumentInfo, ProjectDocumentsClient } from "./seams.ts";

/** The in-memory client plus helpers to change documents "behind the editor's back". */
export interface MemoryDocuments extends ProjectDocumentsClient {
  /** Writes a document as another author would (new revision, no check). */
  writeBehind(id: string, text: string): string;
  /** Number of `put`/`delete` calls (to assert nothing was written). */
  readonly writes: number;
  /** When set, the next call throws this error. */
  failNext: Error | null;
}

/** A client over a fresh in-memory store; `initial` maps id -> text. */
export function createMemoryDocuments(initial: Record<string, string> = {}): MemoryDocuments {
  const store = new Map<string, { revision: string; text: string }>();
  let next = 1;
  let writes = 0;
  const revision = () => `r${next++}`;
  for (const [id, text] of Object.entries(initial)) store.set(id, { revision: revision(), text });
  const client: MemoryDocuments = {
    failNext: null,
    get writes() {
      return writes;
    },
    list(prefix = "") {
      throwIfFailing();
      const infos: ProjectDocumentInfo[] = [...store]
        .filter(([id]) => id.startsWith(prefix))
        .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        .map(([id, value]) => ({
          id,
          type: id.split(".")[0],
          revision: value.revision,
          source: "database",
        }));
      return Promise.resolve(infos);
    },
    get(id) {
      throwIfFailing();
      const value = store.get(id);
      const fetched: FetchedDocument | null = value === undefined
        ? null
        : { id, revision: value.revision, text: value.text };
      return Promise.resolve(fetched);
    },
    put(id, text, expected) {
      throwIfFailing();
      writes++;
      const current = store.get(id);
      const stale = expected === null ? current !== undefined : current?.revision !== expected;
      if (stale) {
        return Promise.resolve(
          {
            ok: false,
            conflict: true,
            currentRevision: current?.revision ?? "",
          } as const,
        );
      }
      const written = { revision: revision(), text };
      store.set(id, written);
      return Promise.resolve({ ok: true, revision: written.revision } as const);
    },
    delete(id, expected) {
      throwIfFailing();
      writes++;
      const current = store.get(id);
      if (current === undefined || current.revision !== expected) {
        return Promise.resolve(
          {
            ok: false,
            conflict: true,
            currentRevision: current?.revision ?? "",
          } as const,
        );
      }
      store.delete(id);
      return Promise.resolve({ ok: true, revision: revision() } as const);
    },
    writeBehind(id, text) {
      const written = { revision: revision(), text };
      store.set(id, written);
      return written.revision;
    },
  };
  function throwIfFailing(): void {
    const error = client.failNext;
    if (error !== null) {
      client.failNext = null;
      throw error;
    }
  }
  return client;
}
