/**
 * Where Local Settings text lives (CORE-18, M05 contract §13.2): `localStorage` with a memory
 * fallback, and plain memory for headless Games, split-view panes and tests. No method throws.
 *
 * `settings_store.ts` re-exports everything here (the public import path).
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { engineErrors } from "../engine_errors.ts";

/**
 * Where settings text lives. No method may throw: `get` returns null on failure; `set` and
 * `remove` catch every error (QuotaExceededError, SecurityError), log TAE9015 once and switch the
 * storage to memory (`persistent` becomes false).
 */
export interface SettingsStorage {
  get(key: string): string | null;
  set(key: string, text: string): void;
  remove(key: string): void;
  /** False for memory storage and when localStorage is unavailable. */
  readonly persistent: boolean;
  /** Calls `listener` when another tab changed `key` (localStorage `storage` event); memory storage never calls it. */
  watch?(key: string, listener: (text: string | null) => void): () => void;
}

/** Memory-backed storage (headless Games, split-view panes, tests); two Games may share one. */
export function memorySettingsStorage(initial?: Readonly<Record<string, string>>): SettingsStorage {
  const values = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    persistent: false,
    get: (key) => values.get(key) ?? null,
    set: (key, text) => void values.set(key, text),
    remove: (key) => void values.delete(key),
  };
}

/** The part of a `storage` event the watcher reads. */
interface StorageEventLike {
  readonly key: string | null;
  readonly newValue: string | null;
  readonly storageArea?: unknown;
}

/** The window-like target of `storage` events (globalThis in browsers). */
interface StorageEventSource {
  addEventListener(type: "storage", listener: (event: Event) => void): void;
  removeEventListener(type: "storage", listener: (event: Event) => void): void;
}

/**
 * localStorage-backed storage; falls back to memory (TAE9015 once) when access throws. Without an
 * argument it uses `globalThis.localStorage` (memory when absent); `null` means "unavailable".
 */
export function localSettingsStorage(storage?: Storage | null): SettingsStorage {
  const log = getLogger("engine");
  let backing: Storage | null = null;
  if (storage !== undefined) {
    backing = storage;
  } else {
    try {
      backing = (globalThis as { localStorage?: Storage }).localStorage ?? null;
    } catch {
      log.warn(engineErrors.settingsStorageUnavailable({ operation: "access" }));
    }
  }
  const watched = backing;
  const memory = memorySettingsStorage();
  const fail = (operation: string) => {
    if (backing === null) return;
    backing = null;
    log.warn(engineErrors.settingsStorageUnavailable({ operation }));
  };
  return {
    get persistent() {
      return backing !== null;
    },
    get(key) {
      if (backing === null) return memory.get(key);
      try {
        return backing.getItem(key);
      } catch {
        fail("read");
        return memory.get(key);
      }
    },
    set(key, text) {
      if (backing !== null) {
        try {
          backing.setItem(key, text);
          return;
        } catch {
          fail("write");
        }
      }
      memory.set(key, text);
    },
    remove(key) {
      if (backing !== null) {
        try {
          backing.removeItem(key);
          return;
        } catch {
          fail("remove");
        }
      }
      memory.remove(key);
    },
    watch(key, listener) {
      const source = globalThis as Partial<StorageEventSource>;
      if (
        watched === null || typeof source.addEventListener !== "function" ||
        typeof source.removeEventListener !== "function"
      ) {
        return () => {};
      }
      const handler = (event: Event) => {
        const change = event as unknown as StorageEventLike;
        if (backing === null) return;
        if (change.storageArea != null && change.storageArea !== watched) return;
        // key null: another tab called clear().
        if (change.key === null) listener(null);
        else if (change.key === key) listener(change.newValue);
      };
      source.addEventListener("storage", handler);
      return () => source.removeEventListener!("storage", handler);
    },
  };
}
