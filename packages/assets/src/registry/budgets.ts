/**
 * Asset memory budgets (PERF-02, M04 §10.5): after each load the registry adds the loader's
 * `gpuBytes` (textures, meshes) or the byte size (data) to its category; exceeding a budget logs
 * TAE7008 once per category until usage drops below 90 %.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import type { AssetId, AssetType } from "../asset_id.ts";

/** Memory budgets per Asset category, in bytes. */
export interface AssetBudgets {
  /** Default 1 GiB desktop, 256 MiB on coarse-pointer devices (PERF-02). */
  readonly textureBytes: number;
  /** Default 256 MiB / 96 MiB. */
  readonly meshBytes: number;
  /** Default 64 MiB / 32 MiB. */
  readonly dataBytes: number;
}

const MIB = 1024 * 1024;

/** The default budgets for desktop and mobile (coarse-pointer) devices. */
export const DEFAULT_ASSET_BUDGETS: {
  readonly desktop: AssetBudgets;
  readonly mobile: AssetBudgets;
} = Object.freeze({
  desktop: Object.freeze({ textureBytes: 1024 * MIB, meshBytes: 256 * MIB, dataBytes: 64 * MIB }),
  mobile: Object.freeze({ textureBytes: 256 * MIB, meshBytes: 96 * MIB, dataBytes: 32 * MIB }),
});

/** Internal: the device's default budgets (mobile when the primary pointer is coarse). */
export function defaultAssetBudgets(): AssetBudgets {
  const matchMedia = (globalThis as { matchMedia?: (query: string) => { matches: boolean } })
    .matchMedia;
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  return coarse ? DEFAULT_ASSET_BUDGETS.mobile : DEFAULT_ASSET_BUDGETS.desktop;
}

/** The three budget categories. */
export type BudgetCategory = "texture" | "mesh" | "data";

/** Internal: the category an Asset type counts toward. */
export function budgetCategoryOf(type: AssetType): BudgetCategory {
  return type === "texture" ? "texture" : type === "mesh" ? "mesh" : "data";
}

/** Fraction of a budget usage must drop below before TAE7008 can be logged again. */
const REARM_FRACTION = 0.9;

/** How many of the largest Assets TAE7008 names. */
const LARGEST_NAMED = 3;

/** Internal: bytes per category, per Asset, and the TAE7008 warning state. */
export interface BudgetTracker {
  readonly budgets: AssetBudgets;
  /** Bytes per category (a fresh object). */
  bytes(): { readonly texture: number; readonly mesh: number; readonly data: number };
  /** Count `bytes` for `id` (replacing what it counted before); logs TAE7008 when a budget is crossed. */
  add(id: AssetId, category: BudgetCategory, bytes: number): void;
  /** Stop counting `id`. */
  remove(id: AssetId): void;
  /** Bytes counted for `id` (0 when none). */
  bytesOf(id: AssetId): number;
}

/** Internal: a tracker over `budgets` that logs to `log`. */
export function createBudgetTracker(budgets: AssetBudgets, log: Logger): BudgetTracker {
  const totals: Record<BudgetCategory, number> = { texture: 0, mesh: 0, data: 0 };
  const perAsset = new Map<AssetId, { category: BudgetCategory; bytes: number }>();
  const warned = new Set<BudgetCategory>();
  const limitOf = (category: BudgetCategory): number =>
    category === "texture"
      ? budgets.textureBytes
      : category === "mesh"
      ? budgets.meshBytes
      : budgets.dataBytes;

  const rearm = (category: BudgetCategory): void => {
    if (totals[category] < limitOf(category) * REARM_FRACTION) warned.delete(category);
  };

  const remove = (id: AssetId): void => {
    const counted = perAsset.get(id);
    if (counted === undefined) return;
    perAsset.delete(id);
    totals[counted.category] -= counted.bytes;
    rearm(counted.category);
  };

  return {
    budgets,
    bytes: () => ({ ...totals }),
    add(id, category, bytes) {
      remove(id);
      const counted = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
      perAsset.set(id, { category, bytes: counted });
      totals[category] += counted;
      const limit = limitOf(category);
      if (totals[category] <= limit || warned.has(category)) return;
      warned.add(category);
      const largest = [...perAsset.entries()]
        .filter(([, entry]) => entry.category === category)
        .sort((a, b) => b[1].bytes - a[1].bytes || (a[0] < b[0] ? -1 : 1))
        .slice(0, LARGEST_NAMED)
        .map(([assetId]) => assetId);
      log.warn(
        assetsErrors.assetBudgetExceeded({
          category,
          bytes: totals[category],
          budget: limit,
          largest,
        }),
      );
    },
    remove,
    bytesOf: (id) => perAsset.get(id)?.bytes ?? 0,
  };
}
