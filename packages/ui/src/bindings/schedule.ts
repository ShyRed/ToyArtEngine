/**
 * The read/write schedule (M05 contract §3.5): custom DOM work batched into the flush passes, so
 * every read runs before the first write (I3).
 *
 * @module
 */

/** Custom DOM work batched into the flush passes (reads before writes, I3). */
export interface UiSchedule {
  /** Runs `read` in the read pass of the next flush (once). */
  read(read: () => void): void;
  /** Runs `write` in the write pass of the next flush (once). */
  write(write: () => void): void;
}

/** The schedule plus the pass entry points the flush calls. */
export interface UiScheduleRuntime extends UiSchedule {
  /** Read pass: runs the queued reads (reads queued meanwhile run in the next flush). */
  runReads(): void;
  /**
   * Write pass: runs the writes queued before it started (writes queued by read callbacks of this
   * flush included); writes queued during it run in the next flush.
   */
  runWrites(): void;
  /** Drops every queued callback (teardown). */
  clear(): void;
}

/** A new, empty schedule. */
export function createUiSchedule(): UiScheduleRuntime {
  let reads: (() => void)[] = [];
  let writes: (() => void)[] = [];
  let spareReads: (() => void)[] = [];
  let spareWrites: (() => void)[] = [];
  return {
    read(read) {
      reads.push(read);
    },
    write(write) {
      writes.push(write);
    },
    runReads() {
      const running = reads;
      reads = spareReads;
      for (let i = 0; i < running.length; i++) running[i]();
      running.length = 0;
      spareReads = running;
    },
    runWrites() {
      const running = writes;
      writes = spareWrites;
      for (let i = 0; i < running.length; i++) running[i]();
      running.length = 0;
      spareWrites = running;
    },
    clear() {
      reads.length = 0;
      writes.length = 0;
    },
  };
}
