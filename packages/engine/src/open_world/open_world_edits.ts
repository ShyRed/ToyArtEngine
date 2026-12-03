/**
 * `game.openWorld.editKitPiece` and `editTerrain` (M13 §3.4, §8.6): the built-in Game Actions
 * `EditKitPiece` (112) and `EditTerrain` (113) through `game.actions`, with the inputs in metres
 * turned into the wire's millimetres and Chunk-local positions. A Game error (TAE8951..TAE8954)
 * resolves as `{ ok: false, code, key }`; transport problems (offline TAE8111, timeouts) reject.
 *
 * Internal module.
 *
 * @module
 */

import type { World } from "@toyart/core";
import {
  EditKitPiece,
  type EditKitPieceRequest,
  type EditOpRefData,
  EditTerrain,
  type EditTerrainRequest,
  GameActionError,
  realtimeErrors,
  type TerrainBrushMode,
} from "@toyart/net";
import { CHUNK_SIZE_M, type ChunkKey } from "@toyart/world";
import { openWorldSourcesOf } from "./open_world_sources.ts";
import type {
  GameActionOutcome,
  KitPieceEditInput,
  TerrainBrushInput,
} from "./open_world_types.ts";

const mm = (metres: number): number => Math.round(metres * 1000);

/** The `EditKitPiece` request of a Kit Piece edit in metres. */
export function kitPieceRequest(key: ChunkKey, edit: KitPieceEditInput): EditKitPieceRequest {
  return {
    chunkX: key.x,
    chunkZ: key.z,
    edit: {
      kit: edit.kit,
      cellSizeMm: mm(edit.cellSize),
      layerHeightMm: mm(edit.layerHeight),
      x: edit.x,
      y: edit.y,
      z: edit.z,
      piece: edit.piece ?? "auto",
      rotation: edit.rotation ?? 0,
      remove: edit.remove ?? false,
    },
  };
}

/** The `EditTerrain` request of a brush in metres (World Position centre). */
export function terrainRequest(brush: TerrainBrushInput): EditTerrainRequest {
  const chunkX = Math.floor(brush.center.x / CHUNK_SIZE_M);
  const chunkZ = Math.floor(brush.center.z / CHUNK_SIZE_M);
  const local = (value: number, chunk: number) =>
    Math.min(Math.max(mm(value - chunk * CHUNK_SIZE_M), 0), CHUNK_SIZE_M * 1000);
  const perMille = brush.mode === "smooth" || brush.mode === "flatten";
  return {
    mode: brush.mode as TerrainBrushMode,
    chunkX,
    chunkZ,
    xMm: local(brush.center.x, chunkX),
    zMm: local(brush.center.z, chunkZ),
    radiusMm: mm(brush.radius),
    strengthMm: perMille
      ? Math.round(Math.min(Math.max(brush.strength, 0), 1) * 1000)
      : mm(brush.strength),
    targetMm: brush.mode === "flatten" ? mm(brush.target ?? 0) : 0,
    material: brush.mode === "paint" ? brush.material ?? "" : "",
  };
}

/** Runs a Game Action and turns a Game error into an outcome. */
async function outcomeOf<T>(call: () => Promise<T>): Promise<GameActionOutcome<T>> {
  try {
    return { ok: true, result: await call() };
  } catch (error) {
    if (error instanceof GameActionError) {
      return { ok: false, code: error.gameError.code, key: error.gameError.key };
    }
    throw error;
  }
}

/** `game.openWorld.editKitPiece`. */
export function editKitPiece(
  world: World,
  key: ChunkKey,
  edit: KitPieceEditInput,
): Promise<GameActionOutcome<EditOpRefData>> {
  const actions = openWorldSourcesOf(world).actions(world);
  if (actions === null) return Promise.reject(offline("game.openWorld.editKitPiece()"));
  const request = kitPieceRequest(key, edit);
  return outcomeOf(async () => (await actions.call(EditKitPiece, request)).op);
}

/** `game.openWorld.editTerrain`. */
export function editTerrain(
  world: World,
  brush: TerrainBrushInput,
): Promise<GameActionOutcome<{ readonly ops: readonly EditOpRefData[] }>> {
  const actions = openWorldSourcesOf(world).actions(world);
  if (actions === null) return Promise.reject(offline("game.openWorld.editTerrain()"));
  const request = terrainRequest(brush);
  return outcomeOf(async () => ({ ops: (await actions.call(EditTerrain, request)).ops }));
}

function offline(site: string): Error {
  return realtimeErrors.notConnected({ site, status: "offline" });
}
