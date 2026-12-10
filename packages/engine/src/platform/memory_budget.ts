/**
 * Memory budget warnings at run time (PERF-02; M18 contract §4.1): TAE9050 (warn, once per kind)
 * when the JS heap (`performance.memory.usedJSHeapSize`, where the browser has it) exceeds the
 * heap budget of the device class, or the Asset registry's texture bytes exceed the texture
 * budget. Device class: `mobile` with a coarse pointer, else `desktop`. The browser Game checks
 * every {@link MEMORY_CHECK_INTERVAL_MS}, never per Frame.
 *
 * Internal module.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import { platformErrors } from "./platform_errors.ts";

/** The PERF-02 budgets, MB (the `limits.memory` numbers of `tools/perf/budgets.json`). */
export const MEMORY_BUDGETS_MB = /* @__PURE__ */ Object.freeze({
  desktop: Object.freeze({ heap: 512, texture: 1024 }),
  mobile: Object.freeze({ heap: 512, texture: 256 }),
});

/** Time between two checks, ms. */
export const MEMORY_CHECK_INTERVAL_MS = 5000;

const MIB = 1024 * 1024;

/** What one check reads (a test seam). */
export interface MemoryBudgetSource {
  /** `capabilities.coarsePointer`: the mobile budgets apply. */
  coarsePointer(): boolean;
  /** JS heap bytes, or null where the browser does not report it. */
  heapBytes(): number | null;
  /** Texture bytes of the Asset registry. */
  textureBytes(): number;
}

/** The JS heap in bytes where `performance.memory` exists (Chromium), else null. */
export function performanceHeapBytes(): number | null {
  const memory = (globalThis.performance as { memory?: { usedJSHeapSize?: number } } | undefined)
    ?.memory;
  const used = memory?.usedJSHeapSize;
  return typeof used === "number" ? used : null;
}

/** A checker that logs TAE9050 at most once per kind; call `check()` periodically. */
export function createMemoryBudgetWatch(
  source: MemoryBudgetSource,
  log: Pick<Logger, "warn">,
): { check(): void } {
  const warned = { heap: false, texture: false };
  const warn = (kind: "heap" | "texture", bytes: number, deviceClass: "desktop" | "mobile") => {
    const budgetMb = MEMORY_BUDGETS_MB[deviceClass][kind];
    if (warned[kind] || bytes <= budgetMb * MIB) return;
    warned[kind] = true;
    log.warn(platformErrors.memoryBudgetExceeded({
      kind,
      usedMb: bytes / MIB,
      budgetMb,
      deviceClass,
    }));
  };
  return {
    check() {
      const deviceClass = source.coarsePointer() ? "mobile" : "desktop";
      const heap = source.heapBytes();
      if (heap !== null) warn("heap", heap, deviceClass);
      warn("texture", source.textureBytes(), deviceClass);
    },
  };
}
