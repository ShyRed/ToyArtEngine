/**
 * Loading progress (AST-12, M04 §10.8): what preloads and Level loads report after every item.
 *
 * @module
 */

/** Progress of a preload, by items and by manifest bytes. */
export interface LoadProgress {
  readonly loadedItems: number;
  readonly totalItems: number;
  /** From manifest sizes. */
  readonly loadedBytes: number;
  readonly totalBytes: number;
  /** 0..1 by bytes (items when every size is 0). */
  readonly fraction: number;
}

/** Internal: counts finished items of one preload and reports a {@link LoadProgress} after each. */
export interface ProgressTracker {
  /** Mark one item (of `bytes` manifest bytes) finished, ready or failed, and report. */
  finish(bytes: number): void;
  /** The current progress. */
  current(): LoadProgress;
}

/** Internal: a tracker over `sizes` (manifest bytes per item) reporting to `onProgress`. */
export function createProgressTracker(
  sizes: readonly number[],
  onProgress: ((progress: LoadProgress) => void) | undefined,
): ProgressTracker {
  const totalItems = sizes.length;
  let totalBytes = 0;
  for (const size of sizes) totalBytes += Math.max(0, size);
  let loadedItems = 0;
  let loadedBytes = 0;
  const current = (): LoadProgress => {
    const fraction = totalBytes > 0
      ? loadedBytes / totalBytes
      : totalItems > 0
      ? loadedItems / totalItems
      : 1;
    return { loadedItems, totalItems, loadedBytes, totalBytes, fraction: Math.min(1, fraction) };
  };
  return {
    finish(bytes) {
      loadedItems = Math.min(totalItems, loadedItems + 1);
      loadedBytes = Math.min(totalBytes, loadedBytes + Math.max(0, bytes));
      onProgress?.(current());
    },
    current,
  };
}
