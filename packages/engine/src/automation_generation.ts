/**
 * Automation additions of M11 (contract §12.3; `ToyArtAutomation` stays `version: 1`):
 * `__toyart.generation.whenIdle()` resolves when no generation job is pending and no result waits
 * to be applied, and `__toyart.generation.stats()` returns `game.generation.stats()` as JSON. M21
 * (§18.1) adds `__toyart.generation.loadReport()`, the generation load report of the last Level
 * load of a browser Game (null until one finished, and always in headless Games). Like all of `window.__toyart`, it exists only in dev and
 * automation builds.
 *
 * Since M21 (§11.2) `__toyart.generation.whenIdle()` in a browser Game also waits for every
 * Texture Bake (`renderer.bakes.whenIdle()`): bakes the Generation Cache missed render after the
 * first playable Frame, and frozen-time captures, the visual cases and the Art Review sheet wait
 * here for the final pixels. Since M24 (§3.3) both are one settle over the generation Work
 * Queues (`texture-bakes` among them), so `whenIdle()` is `game.generation.whenIdle()`.
 *
 * @module
 */

import type { AutomationHost } from "./automation.ts";
import type { AutomationGuard } from "./automation_style.ts";
import type { GenerationStats } from "./generation/generation_facade.ts";
import type { GenerationLoadReport } from "./generation/load_report.ts";

/** `__toyart.generation` (M11 §12.3). */
export interface GenerationAutomation {
  /**
   * `game.generation.whenIdle()`: generated content of the current Level is applied; in a browser
   * Game also every Texture Bake is resident (`renderer.bakes.whenIdle()`, M21 §11.2).
   */
  whenIdle(): Promise<void>;
  /** `game.generation.stats()`: pool size, pending jobs, applied results, batches, instances. */
  stats(): GenerationStats;
  /** The generation load report of the last Level load, or null (M21 §18.1). */
  loadReport(): GenerationLoadReport | null;
}

/** The M11 automation member (merged into ToyArtAutomation). */
export interface GenerationAutomationMember {
  readonly generation: GenerationAutomation;
}

/** Builds `__toyart.generation` for a Game. */
export function createGenerationAutomation(
  host: AutomationHost,
  guard: AutomationGuard,
): GenerationAutomationMember {
  const generation = () => host.game.generation;
  return {
    generation: {
      whenIdle: async () => {
        await guard("generation.whenIdle", () => generation()).whenIdle(); // M24: bakes too
      },
      stats: () => guard("generation.stats", () => ({ ...generation().stats() })),
      loadReport: () => host.generationLoadReport?.() ?? null,
    },
  };
}
