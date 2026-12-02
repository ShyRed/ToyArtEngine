/**
 * Automation additions of M12 (contract §13.5; `ToyArtAutomation` stays `version: 1`):
 * `__toyart.critical.*` mirrors `game.critical` with JSON-safe results, plus `colliders()`, the
 * runtime colliders built from Critical Data, and `setWorking()`, the editor's working-setting seam. Like all of `window.__toyart`, it exists only in dev
 * and automation builds.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { AutomationHost } from "./automation.ts";
import type { AutomationGuard } from "./automation_style.ts";
import type { CriticalPreviewResult, CriticalStats } from "./critical/critical_facade.ts";
import {
  criticalRuntimeOf,
  type LevelRecipeSettingData,
  setWorkingLevelRecipe,
} from "./critical/critical_runtime.ts";

/** Side of the height sample grid of {@link CriticalSummary.heights}. */
const SAMPLE_GRID = 9;

/** `__toyart.critical.current()`: a JSON-safe summary of the Level's Critical Data. */
export interface CriticalSummary {
  readonly revision: number;
  readonly recipe: string;
  readonly chunk: { readonly x: number; readonly z: number };
  /** Output kinds in step order ("terrain", "layout", "placements", "game"). */
  readonly outputs: readonly string[];
  /** Gameplay Objects of every placement output, spawn points included. */
  readonly objects: number;
  /** 9 × 9 World heights over the Chunk (row-major, z rows), or null without terrain. */
  readonly heights: readonly number[] | null;
}

/** One runtime collider: shape kind, World centre and full size (heightfield: its extent). */
export interface CriticalColliderSummary {
  readonly kind: string;
  readonly center: { readonly x: number; readonly y: number; readonly z: number };
  readonly size: { readonly x: number; readonly y: number; readonly z: number };
}

/** `__toyart.critical` (M12 §13.5). */
export interface CriticalAutomation {
  /** Summary of `game.critical.current()`, or null. */
  current(): CriticalSummary | null;
  /** `game.critical.heightAt(x, z)`; null without terrain. */
  heightAt(x: number, z: number): number | null;
  /** `game.critical.stats()`. */
  stats(): CriticalStats;
  /** `game.critical.whenReady()`. */
  whenReady(): Promise<void>;
  /** `game.critical.preview(setting)`. */
  preview(setting: LevelRecipeSettingData | null): Promise<CriticalPreviewResult>;
  /** The runtime colliders built from Critical Data, sorted by kind, then x, y, z. */
  colliders(): readonly CriticalColliderSummary[];
  /**
   * The working Level Recipe setting the editor's Generation section sets (§14); no argument goes
   * back to the Level document's. Cosmetic overrides apply at once, on this client only.
   */
  setWorking(setting?: LevelRecipeSettingData | null): void;
}

/** The M12 automation member (merged into ToyArtAutomation). */
export interface CriticalAutomationMember {
  readonly critical: CriticalAutomation;
}

/** Builds `__toyart.critical` for a Game. */
export function createCriticalAutomation(
  host: AutomationHost,
  guard: AutomationGuard,
): CriticalAutomationMember {
  const critical = () => host.game.critical;
  return {
    critical: {
      current: () => guard("critical.current", () => summarize(host)),
      heightAt: (x, z) => guard("critical.heightAt", () => critical().heightAt(x, z) ?? null),
      stats: () => guard("critical.stats", () => ({ ...critical().stats() })),
      whenReady: () => guard("critical.whenReady", () => critical()).whenReady(),
      preview: (setting) => guard("critical.preview", () => critical()).preview(setting),
      colliders: () => guard("critical.colliders", () => criticalColliders(host.game.world)),
      setWorking: (setting) =>
        guard("critical.setWorking", () => setWorkingLevelRecipe(host.game.world, setting)),
    },
  };
}

function summarize(host: AutomationHost): CriticalSummary | null {
  const facade = host.game.critical;
  const data = facade.current();
  if (data === undefined) return null;
  let objects = 0;
  for (const step of data.outputs) {
    if (step.output.kind === "placements") objects += step.output.data.objects.length;
  }
  const hasTerrain = data.outputs.some((step) => step.output.kind === "terrain");
  let heights: number[] | null = null;
  if (hasTerrain) {
    heights = [];
    for (let row = 0; row < SAMPLE_GRID; row++) {
      for (let column = 0; column < SAMPLE_GRID; column++) {
        const x = data.chunk.x * 64 + (column * 64) / (SAMPLE_GRID - 1);
        const z = data.chunk.z * 64 + (row * 64) / (SAMPLE_GRID - 1);
        heights.push(facade.heightAt(x, z) ?? 0);
      }
    }
  }
  return {
    revision: data.revision,
    recipe: data.recipe,
    chunk: { x: data.chunk.x, z: data.chunk.z },
    outputs: data.outputs.map((step) => step.output.kind),
    objects,
    heights,
  };
}

/** The runtime colliders of `world`'s Critical Data Entities (also the engine's test seam). */
export function criticalColliders(world: World): CriticalColliderSummary[] {
  const result: CriticalColliderSummary[] = [];
  for (const entity of criticalRuntimeOf(world).entities) {
    const collider = entity.collider;
    const transform = entity.transform;
    if (collider === undefined || transform === undefined) continue;
    const p = transform.position;
    const offset = collider.offset.position;
    const center = { x: p.x + offset.x, y: p.y + offset.y, z: p.z + offset.z };
    result.push({ kind: collider.shape.kind, center, size: sizeOf(collider.shape) });
  }
  return result.sort((a, b) =>
    a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.center.x - b.center.x ||
      a.center.y - b.center.y || a.center.z - b.center.z
  );
}

function sizeOf(shape: NonNullable<World["entities"][number]["collider"]>["shape"]) {
  switch (shape.kind) {
    case "box":
      return { x: shape.size.x, y: shape.size.y, z: shape.size.z };
    case "sphere":
      return { x: shape.radius * 2, y: shape.radius * 2, z: shape.radius * 2 };
    case "capsule":
      return { x: shape.radius * 2, y: shape.height, z: shape.radius * 2 };
    case "heightfield":
      return { x: shape.size.x, y: shape.size.y, z: shape.size.z };
    default:
      return { x: 0, y: 0, z: 0 };
  }
}
