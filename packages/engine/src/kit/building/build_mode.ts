/**
 * Build Mode (M16 contract §14, GPK-11): a ghost of the selected palette entry follows the aim
 * point, snapped to the Kit Piece grid or `gridM`; place and remove go through `EditKitPiece`,
 * `EditTerrain`, `BuildPlace` and `BuildRemove` online (the server checks permission, range, quota
 * and cost) and apply locally offline.
 *
 * @module
 */

import type { AssetId } from "@toyart/assets";
import type { GameBase } from "../../game.ts";

/** One entry of the Build Mode palette. */
export type BuildPaletteEntry =
  | {
    readonly kind: "kitPiece";
    readonly kit: string;
    readonly piece: string;
    readonly labelKey: string;
  }
  | { readonly kind: "prefab"; readonly prefab: AssetId; readonly labelKey: string }
  | {
    readonly kind: "terrain";
    readonly mode: "raise" | "lower" | "flatten" | "paint";
    readonly labelKey: string;
  };

/** Options of {@link createBuildMode}. */
export interface BuildModeOptions {
  /** The Local Player who builds; default 0. */
  readonly slot?: number;
  /** At least one entry (TAE9043). */
  readonly palette: readonly BuildPaletteEntry[];
  /** Client hint of the build range (m); default 8 (the server checks its own). */
  readonly rangeM?: number;
  /** Entity snap (m); default 0.5. */
  readonly gridM?: number;
}

/** A Build Mode controller. */
export interface BuildMode {
  readonly active: boolean;
  /** Index of the selected palette entry. */
  readonly selected: number;
  enter(): void;
  exit(): void;
  select(index: number): void;
  /** Rotates the ghost by `steps` quarter turns. */
  rotate(steps: number): void;
  /** Places the selected entry at the ghost; rejects with the server's error (shown as a toast). */
  place(): Promise<void>;
  /** Removes what the aim point hits (a built Prefab or a Kit Piece cell). */
  remove(): Promise<void>;
  dispose(): void;
}

/** A Build Mode for one Local Player; TAE9043 without a palette or for an unknown entry. */
export function createBuildMode(_game: GameBase, _options: BuildModeOptions): BuildMode {
  throw new Error("not implemented: createBuildMode");
}
