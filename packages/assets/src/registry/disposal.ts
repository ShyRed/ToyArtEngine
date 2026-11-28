/**
 * The release-to-zero disposal queue (AST-10, M04 §10.5): when an Asset's count reaches 0 it is
 * queued, and disposed at the end of the current Frame (`render.draw` end in browsers, the end of
 * `step()` headless) unless it was re-acquired first. A Level load acquires the new Level's group
 * before releasing the old one, so shared Assets never unload.
 *
 * Internal module.
 *
 * @module
 */

import type { AssetRecord } from "./asset_record.ts";

/** Records whose count reached 0 in the current Frame. */
export interface DisposalQueue {
  /** Queue a record whose count reached 0. */
  add(record: AssetRecord): void;
  /** Number of queued records. */
  readonly size: number;
  /**
   * End of Frame: hands every queued record whose count is still 0 to `dispose` (in queue order)
   * and empties the queue; returns how many were disposed.
   */
  flush(dispose: (record: AssetRecord) => void): number;
}

/** Internal: an empty queue. */
export function createDisposalQueue(): DisposalQueue {
  const queued = new Set<AssetRecord>();
  return {
    add(record) {
      queued.add(record);
    },
    get size(): number {
      return queued.size;
    },
    flush(dispose) {
      if (queued.size === 0) return 0;
      const records = [...queued];
      queued.clear();
      let disposed = 0;
      for (const record of records) {
        if (record.refs > 0) continue; // re-acquired in the same Frame
        dispose(record);
        disposed += 1;
      }
      return disposed;
    },
  };
}
