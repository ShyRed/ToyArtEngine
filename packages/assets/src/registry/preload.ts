/**
 * Preloading a set of Assets (AST-10, AST-12, M04 §10.5, §10.8): acquire every ID, report a
 * {@link LoadProgress} after every item (by manifest bytes), wait until each one is ready or
 * failed, and return the handles as one {@link AssetGroup}. Never rejects for failed Assets.
 *
 * Internal module.
 *
 * @module
 */

import { assetsErrors } from "../assets_errors.ts";
import type { AssetId } from "../asset_id.ts";
import type { AssetGroup, AssetHandle } from "./asset_handle.ts";
import { createProgressTracker, type LoadProgress } from "./progress.ts";

/** Options of a preload. */
export interface PreloadOptions {
  readonly onProgress?: (progress: LoadProgress) => void;
  /** Aborting releases every handle and rejects with the signal's reason. */
  readonly signal?: AbortSignal;
}

/** What a preload needs from the registry. */
export interface PreloadHost {
  acquire(id: AssetId): AssetHandle;
  /** Manifest size of an ID (0 when unknown). */
  sizeOf(id: AssetId): number;
}

/** Resolves once `handle` is ready or failed (never rejects). */
function settled(handle: AssetHandle): Promise<void> {
  return handle.ready.then(() => {}, () => {});
}

/** A group over `handles`; `release()` drops each handle once (TAE7009 when called twice). */
function groupOf(handles: readonly AssetHandle[]): AssetGroup {
  const ids = handles.map((handle) => handle.id);
  const failed = handles.filter((handle) => handle.status === "failed").map((handle) => handle.id);
  let released = false;
  return {
    ids,
    failed,
    release(): void {
      if (released) throw assetsErrors.handleReleasedTwice({ id: `group (${ids.join(", ")})` });
      released = true;
      for (const handle of handles) handle.release();
    },
  };
}

/** Acquire `ids` (duplicates and aliases of one Asset counted once) and wait for all of them. */
export async function preloadAssets(
  host: PreloadHost,
  ids: readonly AssetId[],
  options: PreloadOptions = {},
): Promise<AssetGroup> {
  const { signal, onProgress } = options;
  signal?.throwIfAborted();
  const handles: AssetHandle[] = [];
  const seen = new Set<AssetId>();
  for (const id of ids) {
    const handle = host.acquire(id);
    if (seen.has(handle.id)) {
      handle.release();
      continue;
    }
    seen.add(handle.id);
    handles.push(handle);
  }
  const sizes = handles.map((handle) => host.sizeOf(handle.id));
  const tracker = createProgressTracker(sizes, onProgress);
  if (handles.length === 0) onProgress?.(tracker.current());
  const all = Promise.all(handles.map((handle, index) =>
    settled(handle).then(() => {
      if (!signal?.aborted) tracker.finish(sizes[index]);
    })
  ));
  if (signal !== undefined) {
    let onAbort = (): void => {};
    const aborted = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      await Promise.race([all, aborted]);
    } catch (reason) {
      for (const handle of handles) handle.release();
      throw reason;
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  } else {
    await all;
  }
  return groupOf(handles);
}
