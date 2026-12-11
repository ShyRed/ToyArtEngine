/**
 * Build Mode (M16 contract §14, GPK-11): a ghost of the selected palette entry follows the aim
 * point, snapped to the Kit Piece grid or `gridM`; place and remove go through `EditKitPiece`,
 * `EditTerrain`, `BuildPlace` and `BuildRemove` online (the server checks permission, range, quota
 * and cost) and apply locally offline.
 *
 * The aim point is set with `aimAt` (a cursor or camera raycast of the Game's); without one, the
 * `kitBuilding` Plugin aims 2 m in front of the slot's Player Character each Frame and drives the
 * ghost, the palette strip and the default input. Without that Plugin, place and remove still work
 * at the last aim point.
 *
 * @module
 */

import type { AssetId } from "@toyart/assets";
import { type EntityId, type Vec3, type World } from "@toyart/core";
import type { ActionName, AxisName } from "@toyart/input";
import { GameActionError } from "@toyart/net";
import { KIT_PIECE_KINDS } from "@toyart/procgen";
import type { GameBase } from "../../game.ts";
import { linkedGame } from "../../game_link.ts";
import { kitErrors } from "../kit_errors.ts";
import { localPlayerCharacter } from "../../local_coop/local_player_characters.ts";
import { type BuildContext, kitFrameOf, placeEntry, removeAt } from "./build_actions.ts";
import { kitCellCenter, kitCellOf, snapToGrid } from "./build_snapping.ts";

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
  /**
   * The Actions the `kitBuilding` Plugin reads for this mode's Local Player; unset ones keep
   * {@link BUILD_MODE_ACTIONS}. A Game whose `dash` moves the Character picks another remove.
   */
  readonly actions?: Partial<BuildModeActions>;
}

/** The input of Build Mode the `kitBuilding` Plugin reads (M16 §14). */
export interface BuildModeActions {
  /** Pressed: place the selected entry. */
  readonly place: ActionName;
  /** Pressed: remove what the aim point hits. */
  readonly remove: ActionName;
  /** Pressed: select the previous palette entry. */
  readonly previous: ActionName;
  /** Pressed: select the next palette entry. */
  readonly next: ActionName;
  /** A one-dimensional Axis: past ±0.5 rotates the ghost a quarter turn (once per push). */
  readonly rotate: AxisName;
}

/** The default Build Mode Actions (M16 §14). */
export const BUILD_MODE_ACTIONS: Readonly<BuildModeActions> = /* @__PURE__ */ Object.freeze({
  place: "interact",
  remove: "dash",
  previous: "menuLeft",
  next: "menuRight",
  rotate: "zoom",
});

/** Where the selected entry would go now. */
export interface BuildTarget {
  /** The snapped World Position (a Kit Piece's cell base centre). */
  readonly position: Readonly<Vec3>;
  /** True within `rangeM` of the builder's Player Character (true without a Character). */
  readonly inRange: boolean;
}

/** A Build Mode controller. */
export interface BuildMode {
  readonly active: boolean;
  /** Index of the selected palette entry. */
  readonly selected: number;
  /** The ghost's placement for the current aim point, or null without one. */
  readonly target: BuildTarget | null;
  enter(): void;
  exit(): void;
  select(index: number): void;
  /** Rotates the ghost by `steps` quarter turns. */
  rotate(steps: number): void;
  /** Sets the aim point (the Game's cursor or camera raycast); null returns to the default aim. */
  aimAt(point: Readonly<Vec3> | null): void;
  /** Places the selected entry at the ghost; rejects with the server's error (shown as a toast). */
  place(): Promise<void>;
  /** Removes what the aim point hits (a built Prefab or a Kit Piece cell). */
  remove(): Promise<void>;
  dispose(): void;
}

/** Default build range hint (m). */
export const BUILD_RANGE_M = 8;
/** Default Entity snap (m). */
export const BUILD_GRID_M = 0.5;

/** The Build Modes of each World (the `kitBuilding` Plugin drives the active ones). */
const modes = new WeakMap<World, Set<BuildModeImpl>>();

/** The Build Modes created for `world` (the Plugin's System reads them). */
export function buildModesOf(world: World): ReadonlySet<BuildModeImpl> {
  return modes.get(world) ?? new Set();
}

/** A Build Mode for one Local Player; TAE9043 without a palette or for an unknown entry. */
export function createBuildMode(game: GameBase, options: BuildModeOptions): BuildMode {
  checkPalette(game, options.palette);
  const mode = new BuildModeImpl(game, options);
  let set = modes.get(game.world);
  if (set === undefined) modes.set(game.world, set = new Set());
  set.add(mode);
  return mode;
}

function checkPalette(game: GameBase, palette: readonly BuildPaletteEntry[] | undefined): void {
  if (!Array.isArray(palette) || palette.length === 0) {
    throw kitErrors.buildModeUnavailable({ problem: "the palette has no entries" });
  }
  palette.forEach((entry, index) => {
    const at = `palette[${index}]`;
    if (entry.kind === "prefab" && !game.assets.has(entry.prefab)) {
      throw kitErrors.buildModeUnavailable({ problem: `${at}: unknown Prefab "${entry.prefab}"` });
    }
    if (entry.kind === "kitPiece") {
      const recipes = game.generation.recipes;
      if (!recipes.has(entry.kit) || recipes.get(entry.kit).generator !== "kitPiece") {
        throw kitErrors.buildModeUnavailable({ problem: `${at}: unknown Kit Set "${entry.kit}"` });
      }
      if (entry.piece !== "auto" && !(KIT_PIECE_KINDS as readonly string[]).includes(entry.piece)) {
        throw kitErrors.buildModeUnavailable({
          problem: `${at}: unknown Kit Piece "${entry.piece}"`,
        });
      }
    }
  });
}

/** The controller behind {@link BuildMode}. */
export class BuildModeImpl implements BuildMode {
  readonly slot: number;
  readonly palette: readonly BuildPaletteEntry[];
  readonly rangeM: number;
  readonly gridM: number;
  /** The Actions the Plugin reads (the options over {@link BUILD_MODE_ACTIONS}). */
  readonly actions: Readonly<BuildModeActions>;
  /** Quarter turns of the ghost. */
  turns = 0;
  /** The ghost Entity while active (the Plugin keeps it), or null. */
  ghost: EntityId | null = null;
  /** Unmounts the palette strip the Plugin mounted, or null while none is mounted. */
  unmountStrip: (() => void) | null = null;
  #active = false;
  #selected = 0;
  #explicitAim: Vec3 | null = null;
  #defaultAim: Vec3 | null = null;
  #disposed = false;
  readonly #game: GameBase;
  readonly #context: BuildContext;

  constructor(game: GameBase, options: BuildModeOptions) {
    this.#game = game;
    this.slot = options.slot ?? 0;
    this.palette = options.palette;
    this.rangeM = options.rangeM ?? BUILD_RANGE_M;
    this.gridM = options.gridM ?? BUILD_GRID_M;
    this.actions = Object.freeze({ ...BUILD_MODE_ACTIONS, ...options.actions });
    this.#context = {
      game: () => linkedGame(game.world) ?? game,
      world: game.world,
      slot: this.slot,
      placed: [],
      built: new Set(),
    };
  }

  get active(): boolean {
    return this.#active;
  }

  get selected(): number {
    return this.#selected;
  }

  /** The selected palette entry. */
  get entry(): BuildPaletteEntry {
    return this.palette[this.#selected];
  }

  get target(): BuildTarget | null {
    const aim = this.#explicitAim ?? this.#defaultAim;
    if (aim === null) return null;
    const position = this.#snap(aim);
    const character = localPlayerCharacter(this.#game.world, this.slot);
    const from = character === null
      ? undefined
      : this.#game.world.get(character)?.transform?.position;
    const inRange = from === undefined ||
      Math.hypot(position.x - from.x, position.y - from.y, position.z - from.z) <= this.rangeM;
    return { position, inRange };
  }

  enter(): void {
    if (!this.#disposed) this.#active = true;
  }

  exit(): void {
    this.#active = false;
  }

  select(index: number): void {
    const count = this.palette.length;
    this.#selected = ((Math.trunc(index) % count) + count) % count;
  }

  rotate(steps: number): void {
    this.turns = (((this.turns + Math.trunc(steps)) % 4) + 4) % 4;
  }

  aimAt(point: Readonly<Vec3> | null): void {
    this.#explicitAim = point === null ? null : { x: point.x, y: point.y, z: point.z };
  }

  /** The Plugin's default aim (2 m in front of the Character); used without `aimAt`. */
  setDefaultAim(point: Readonly<Vec3> | null): void {
    this.#defaultAim = point === null ? null : { x: point.x, y: point.y, z: point.z };
  }

  place(): Promise<void> {
    return this.#run((target) =>
      placeEntry(this.#context, this.entry, target.position, this.turns)
    );
  }

  remove(): Promise<void> {
    return this.#run((target) => removeAt(this.#context, this.entry, target.position));
  }

  dispose(): void {
    this.#disposed = true;
    this.#active = false;
    modes.get(this.#game.world)?.delete(this);
    // The Plugin no longer sees this mode, so it cannot clear the ghost and strip: do it here.
    this.clearPresentation();
  }

  /** Despawns the ghost and unmounts the palette strip (leaving Build Mode or disposing it). */
  clearPresentation(): void {
    if (this.ghost !== null) {
      const world = this.#game.world;
      const ghost = world.get(this.ghost);
      if (ghost !== undefined) world.despawn(ghost);
      this.ghost = null;
    }
    const unmount = this.unmountStrip;
    this.unmountStrip = null;
    unmount?.();
  }

  /** Runs an action at the target; refusals (out of range included) show a toast and reject. */
  async #run(action: (target: BuildTarget) => Promise<void>): Promise<void> {
    try {
      const target = this.target;
      if (target === null || !target.inRange) {
        throw new GameActionError("BuildPlace", {
          code: "TAE8967",
          key: "engine.kit.tooFar",
          params: {},
        });
      }
      await action(target);
    } catch (error) {
      const linked = this.#context.game();
      if (error instanceof GameActionError) {
        linked.ui.toasts.show({ text: linked.actions.localize(error), kind: "warning" });
      }
      throw error;
    }
  }

  /** Snaps a point for the selected entry. */
  #snap(point: Readonly<Vec3>): Vec3 {
    const entry = this.entry;
    if (entry.kind !== "kitPiece") return snapToGrid(point, this.gridM);
    const frame = kitFrameOf(this.#game.world, entry.kit);
    return kitCellCenter(kitCellOf(point, frame), frame);
  }
}
