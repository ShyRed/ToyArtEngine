/**
 * Drafts (EDT-13, M08 §12.4): unsaved edits stored locally so a reload or a crash loses nothing.
 *
 * A Draft is `{ id, baseRevision, savedAt, text }` under `toyart.editor.draft.<projectId>.<id>`.
 * Storage is injected (tests pass a Map-backed one); every access is wrapped in try/catch, so a
 * browser without storage simply has no Drafts. Drafts never reach the server.
 *
 * @module
 */

/** How often a dirty Edit State is stored (TUNED). */
export const DRAFT_INTERVAL_MS = 30_000;

/** One stored Draft. */
export interface Draft {
  /** The document id ("level.<name>"). */
  readonly id: string;
  /** The revision the edits are based on (null for a Level not yet saved). */
  readonly baseRevision: string | null;
  /** Milliseconds since the epoch. */
  readonly savedAt: number;
  /** The document text as a save would write it. */
  readonly text: string;
}

/** The subset of the Web Storage API Drafts use. */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The storage key of a Draft. */
export function draftKey(projectId: string, documentId: string): string {
  return `toyart.editor.draft.${projectId}.${documentId}`;
}

/** Reads, writes and deletes the Drafts of one Project. */
export interface DraftStore {
  read(documentId: string): Draft | null;
  write(draft: Draft): void;
  delete(documentId: string): void;
}

/** The browser's localStorage, or null when it is unavailable (private windows, blocked storage). */
export function browserDraftStorage(): DraftStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** A Draft store over `storage`; with null storage every call does nothing. */
export function createDraftStore(projectId: string, storage: DraftStorage | null): DraftStore {
  return {
    read(documentId) {
      if (storage === null) return null;
      try {
        const raw = storage.getItem(draftKey(projectId, documentId));
        return raw === null ? null : parseDraft(raw, documentId);
      } catch {
        return null;
      }
    },
    write(draft) {
      if (storage === null) return;
      try {
        storage.setItem(draftKey(projectId, draft.id), JSON.stringify(draft));
      } catch {
        // Full or blocked storage: the Draft is best effort.
      }
    },
    delete(documentId) {
      if (storage === null) return;
      try {
        storage.removeItem(draftKey(projectId, documentId));
      } catch {
        // Nothing to clean up when storage is blocked.
      }
    },
  };
}

/** A stored Draft, or null when the stored value is not one for `documentId`. */
function parseDraft(raw: string, documentId: string): Draft | null {
  const value = JSON.parse(raw) as Partial<Draft> | null;
  if (
    value === null || typeof value !== "object" || value.id !== documentId ||
    typeof value.text !== "string" || typeof value.savedAt !== "number" ||
    !(typeof value.baseRevision === "string" || value.baseRevision === null)
  ) {
    return null;
  }
  return {
    id: value.id,
    baseRevision: value.baseRevision,
    savedAt: value.savedAt,
    text: value.text,
  };
}

/**
 * The Draft to offer when `documentId` is loaded: any stored Draft for it (a successful save
 * deletes the Draft, so a stored one holds edits that were never saved, from before a reload or a
 * crash). A Draft whose text equals `loadedText` (the loaded document as a save would write it)
 * holds nothing new: it is deleted and not offered.
 */
export function draftToOffer(
  store: DraftStore,
  documentId: string,
  loadedText: string | null = null,
): Draft | null {
  const draft = store.read(documentId);
  if (draft === null) return null;
  if (loadedText !== null && draft.text === loadedText) {
    store.delete(documentId);
    return null;
  }
  return draft;
}

/**
 * True when `draft` was made on another revision than the one loaded (`revision`): restoring it
 * replaces what changed on the server since, so the offer says so.
 */
export function draftIsStale(draft: Draft, revision: string | null): boolean {
  return draft.baseRevision !== revision;
}

/** The timer and page-lifecycle seams of {@link startDraftAutosave} (tests pass fakes). */
export interface DraftScheduler {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  /** Subscribes to `pagehide`; returns the unsubscribe function. */
  onPageHide(callback: () => void): () => void;
  now(): number;
}

/** The browser's timers and `pagehide`. */
export function browserDraftScheduler(): DraftScheduler {
  return {
    setInterval: (callback, ms) => globalThis.setInterval(callback, ms),
    clearInterval: (handle) => globalThis.clearInterval(handle as number),
    onPageHide(callback) {
      globalThis.addEventListener("pagehide", callback);
      return () => globalThis.removeEventListener("pagehide", callback);
    },
    now: () => Date.now(),
  };
}

/** What the autosave reads each time it runs. */
export interface DraftSource {
  /** True when the Edit State has unsaved edits. */
  isDirty(): boolean;
  /** The current document id, revision and save text, or null when there is nothing to store. */
  snapshot():
    | { readonly id: string; readonly baseRevision: string | null; readonly text: string }
    | null;
}

/**
 * Stores a Draft every {@link DRAFT_INTERVAL_MS} while dirty and on `pagehide`. Returns the stop
 * function. A snapshot that throws is skipped (the next run tries again).
 */
export function startDraftAutosave(
  store: DraftStore,
  source: DraftSource,
  scheduler: DraftScheduler,
  intervalMs: number = DRAFT_INTERVAL_MS,
): () => void {
  const storeNow = () => {
    if (!source.isDirty()) return;
    let snapshot;
    try {
      snapshot = source.snapshot();
    } catch {
      return;
    }
    if (snapshot === null) return;
    store.write({ ...snapshot, savedAt: scheduler.now() });
  };
  const handle = scheduler.setInterval(storeNow, intervalMs);
  const unsubscribe = scheduler.onPageHide(storeNow);
  return () => {
    scheduler.clearInterval(handle);
    unsubscribe();
  };
}
