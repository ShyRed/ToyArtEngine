/**
 * Automation additions of M11 (contract §12.3; `ToyArtAutomation` stays `version: 1`):
 * `__toyart.generation.whenIdle()` resolves when no generation job is pending and no result waits
 * to be applied, and `__toyart.generation.stats()` returns `game.generation.stats()` as JSON. Like
 * all of `window.__toyart`, it exists only in dev and automation builds.
 *
 * @module
 */

import type { AutomationHost } from "./automation.ts";
import type { AutomationGuard } from "./automation_style.ts";
import type { GenerationStats } from "./generation/generation_facade.ts";

/** `__toyart.generation` (M11 §12.3). */
export interface GenerationAutomation {
  /** `game.generation.whenIdle()`: generated content of the current Level is applied. */
  whenIdle(): Promise<void>;
  /** `game.generation.stats()`: pool size, pending jobs, applied results, batches, instances. */
  stats(): GenerationStats;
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
      whenIdle: () => guard("generation.whenIdle", () => generation()).whenIdle(),
      stats: () => guard("generation.stats", () => ({ ...generation().stats() })),
    },
  };
}
