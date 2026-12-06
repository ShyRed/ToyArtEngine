/**
 * What Build Mode's place and remove do (M16 contract §14). Online they call the server: Kit
 * Pieces and terrain through `game.openWorld.editKitPiece`/`editTerrain` (Open World Rooms), Prefabs
 * through `BuildPlace`/`BuildRemove`. Offline they apply locally without persistence: Kit Pieces
 * into the Kit Set's Kit Grid (one is spawned at the origin when none exists), Prefabs with
 * `spawnPrefab`. Every refusal is a `GameActionError` (its key is the toast text).
 *
 * Internal to the kit.
 *
 * @module
 */

import { type EntityId, quat, type Vec3, type World } from "@toyart/core";
import {
  BuildPlace,
  BuildPlaceErrors,
  BuildRemove,
  BuildRemoveErrors,
  GameActionError,
  type GameErrorDef,
} from "@toyart/net";
import { spawnPrefab } from "@toyart/world";
import type { GameBase } from "../../game.ts";
import { isOnline } from "../kit_simulates_here.ts";
import { hasResource } from "../npc/npc_world.ts";
import type { BuildPaletteEntry } from "./build_mode.ts";
import {
  chunkKitCellOf,
  DEFAULT_KIT_FRAME,
  type KitCell,
  kitCellOf,
  type KitGridFrame,
  quarterTurnsToMillidegrees,
  toMillimetres,
} from "./build_snapping.ts";

/** Distance within which `remove` finds a built Prefab around the aim point (m). */
export const BUILD_REMOVE_REACH_M = 1;
/** Radius of a terrain entry's brush (m, TUNED). */
export const BUILD_TERRAIN_RADIUS_M = 2;
/** Strength of a raise/lower brush (m at the centre, TUNED). */
export const BUILD_TERRAIN_STRENGTH = 0.5;

/** What place and remove need. */
export interface BuildContext {
  /** The Game (through the `gameLink` handle when linked). */
  game(): GameBase;
  readonly world: World;
  /** Prefab roots placed offline by this Build Mode (remove finds them). */
  readonly placed: EntityId[];
}

/** A refusal shaped like the server's. */
export function buildRefusal(action: string, error: GameErrorDef): GameActionError {
  return new GameActionError(action, { code: error.code, key: error.key, params: {} });
}

/** The first Kit Grid of `kit` in the World, or undefined. */
function kitGridOf(world: World, kit: string) {
  if (!world.registry.components().some((component) => component.name === "kitGrid")) {
    return undefined;
  }
  let found: { id: EntityId; frame: KitGridFrame } | undefined;
  for (const entity of world.query({ with: ["kitGrid", "transform"] }).entities) {
    if (entity.kitGrid.kit !== kit || (found !== undefined && found.id < entity.id)) continue;
    found = {
      id: entity.id,
      frame: {
        origin: entity.transform.position,
        cellSize: entity.kitGrid.cellSize,
        layerHeight: entity.kitGrid.layerHeight,
      },
    };
  }
  return found;
}

/** The grid frame a Kit Piece entry snaps to: its Kit Grid's, else the defaults. */
export function kitFrameOf(world: World, kit: string): KitGridFrame {
  return kitGridOf(world, kit)?.frame ?? DEFAULT_KIT_FRAME;
}

/** Places `entry` at `point` (already snapped) turned by `turns` quarter turns. */
export async function placeEntry(
  context: BuildContext,
  entry: BuildPaletteEntry,
  point: Readonly<Vec3>,
  turns: number,
): Promise<void> {
  const world = context.world;
  const game = context.game();
  const online = isOnline(world);
  switch (entry.kind) {
    case "kitPiece": {
      if (!online) return setLocalCell(world, entry.kit, point, entry.piece, turns, false);
      return editKitPiece(game, world, entry.kit, point, { piece: entry.piece, rotation: turns });
    }
    case "prefab": {
      if (online) {
        await game.actions.call(BuildPlace, {
          prefab: entry.prefab,
          xMm: toMillimetres(point.x),
          yMm: toMillimetres(point.y),
          zMm: toMillimetres(point.z),
          yawMdeg: quarterTurnsToMillidegrees(turns),
        });
        return;
      }
      const root = spawnPrefab(world, entry.prefab, {
        id: freeStableId(world),
        at: point,
        rotation: quat.fromYaw(quat.identity(), (((turns % 4) + 4) % 4) * Math.PI / 2),
      });
      context.placed.push(root);
      return;
    }
    case "terrain": {
      if (!online) return;
      if (!game.openWorld.active) throw buildRefusal("EditTerrain", BuildPlaceErrors.notBuildable);
      const outcome = await game.openWorld.editTerrain({
        mode: entry.mode,
        center: point,
        radius: BUILD_TERRAIN_RADIUS_M,
        strength: entry.mode === "flatten" || entry.mode === "paint" ? 1 : BUILD_TERRAIN_STRENGTH,
        ...(entry.mode === "flatten" ? { target: point.y } : {}),
      });
      if (!outcome.ok) throw outcomeRefusal("EditTerrain", outcome);
      return;
    }
  }
}

/** Removes what `entry` would place at `point`: a Kit Piece cell or a built Prefab. */
export async function removeAt(
  context: BuildContext,
  entry: BuildPaletteEntry,
  point: Readonly<Vec3>,
): Promise<void> {
  const world = context.world;
  const game = context.game();
  const online = isOnline(world);
  switch (entry.kind) {
    case "kitPiece":
      if (!online) return setLocalCell(world, entry.kit, point, entry.piece, 0, true);
      return editKitPiece(game, world, entry.kit, point, { remove: true });
    case "prefab": {
      if (!online) {
        const index = nearestIndex(world, context.placed, point);
        if (index < 0) throw buildRefusal("BuildRemove", BuildRemoveErrors.notRemovable);
        const [root] = context.placed.splice(index, 1);
        world.despawn(world.get(root)!);
        return;
      }
      const stableId = nearestStableId(world, point);
      if (stableId === undefined) throw buildRefusal("BuildRemove", BuildRemoveErrors.notRemovable);
      await game.actions.call(BuildRemove, { stableId });
      return;
    }
    case "terrain":
      return;
  }
}

async function editKitPiece(
  game: GameBase,
  world: World,
  kit: string,
  point: Readonly<Vec3>,
  change: { readonly piece?: string; readonly rotation?: number; readonly remove?: boolean },
): Promise<void> {
  if (!game.openWorld.active) throw buildRefusal("EditKitPiece", BuildPlaceErrors.notBuildable);
  const frame = kitFrameOf(world, kit);
  const cell = chunkKitCellOf(point, frame);
  const outcome = await game.openWorld.editKitPiece(cell.chunk, {
    kit,
    cellSize: frame.cellSize,
    layerHeight: frame.layerHeight,
    x: cell.x,
    y: cell.y,
    z: cell.z,
    ...(change.piece === undefined ? {} : { piece: change.piece }),
    ...(change.rotation === undefined ? {} : { rotation: ((change.rotation % 4) + 4) % 4 }),
    ...(change.remove ? { remove: true } : {}),
  });
  if (!outcome.ok) throw outcomeRefusal("EditKitPiece", outcome);
}

function outcomeRefusal(action: string, outcome: { code: string; key: string }): GameActionError {
  return new GameActionError(action, { code: outcome.code, key: outcome.key, params: {} });
}

/** Offline: sets (or clears) the cell under `point` in the Kit Set's Kit Grid. */
function setLocalCell(
  world: World,
  kit: string,
  point: Readonly<Vec3>,
  piece: string,
  turns: number,
  remove: boolean,
): void {
  const rotation = ((turns % 4) + 4) % 4;
  const grid = kitGridOf(world, kit);
  if (grid === undefined) {
    if (remove) throw buildRefusal("EditKitPiece", BuildRemoveErrors.notRemovable);
    const cell = kitCellOf(point, DEFAULT_KIT_FRAME);
    world.spawn(
      { transform: {}, kitGrid: { kit, cells: [{ ...cell, piece, rotation }] } } as never,
    );
    return;
  }
  const cell = kitCellOf(point, grid.frame);
  const data = world.get(grid.id)!.kitGrid!;
  const cells = data.cells.filter((c) => !sameCell(c, cell));
  if (remove && cells.length === data.cells.length) {
    throw buildRefusal("EditKitPiece", BuildRemoveErrors.notRemovable);
  }
  if (!remove) {
    cells.push({ ...cell, piece: piece as never, rotation });
    cells.sort((a, b) => a.y - b.y || a.z - b.z || a.x - b.x);
  }
  world.add(world.get(grid.id)!, "kitGrid", { ...data, cells } as never);
}

function sameCell(a: KitCell, b: KitCell): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

/** A Stable ID no live Entity has: "build-<n>". */
function freeStableId(world: World): string {
  const ids = hasResource(world, "stableIds") ? world.resource("stableIds") : null;
  for (let n = 1;; n++) {
    const id = `build-${n}`;
    if (ids?.get(id) === undefined) return id;
  }
}

/** Index of the live root in `roots` nearest to `point` within reach, or -1. */
function nearestIndex(world: World, roots: EntityId[], point: Readonly<Vec3>): number {
  let best = -1;
  let bestDistance = BUILD_REMOVE_REACH_M;
  for (let i = 0; i < roots.length; i++) {
    const position = world.get(roots[i])?.transform?.position;
    if (position === undefined) continue;
    const distance = Math.hypot(position.x - point.x, position.z - point.z);
    if (distance <= bestDistance) [best, bestDistance] = [i, distance];
  }
  return best;
}

/** The Stable ID of the Entity nearest to `point` within reach (online removal), or undefined. */
function nearestStableId(world: World, point: Readonly<Vec3>): string | undefined {
  let best: string | undefined;
  let bestDistance = BUILD_REMOVE_REACH_M;
  for (const entity of world.query({ with: ["uid", "transform"] }).entities) {
    const position = entity.transform.position;
    const distance = Math.hypot(position.x - point.x, position.z - point.z);
    if (distance <= bestDistance) [best, bestDistance] = [entity.uid.value, distance];
  }
  return best;
}
