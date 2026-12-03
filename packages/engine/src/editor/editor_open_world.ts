/**
 * The editor's Open World seam (M13 §16.2, EDT-10, EDT-21): `EditorHost.openWorld`, built on
 * `game.openWorld`, the client's Critical Data and Edit Layers and `game.actions.localize`. The
 * editor's `EditorOpenWorldSeam` is its structural twin (the editor never imports the engine).
 *
 * - `heightAt` and `materialsAt` read the terrain of the Chunk under the position: its Critical
 *   Data with its Edit Layer applied when the `editLayers` store has one (Rooms on Levels and Open
 *   Worlds alike), else the generated terrain; null / empty without terrain there.
 * - `editTerrain` sends `EditTerrain` through `game.openWorld.editTerrain` and adds the refusal's
 *   String Table text; a rejection becomes a failed result with the error's code.
 *
 * Internal module.
 *
 * @module
 */

import {
  type CriticalChunk,
  findOutput,
  isToyArtError,
  type TerrainField,
  terrainHeightAt,
  type Vec3,
  type World,
} from "@toyart/core";
import type { GameErrorInfo } from "@toyart/net";
import {
  CHUNK_SIZE_M,
  type ChunkKey,
  chunkKeyOf,
  type ChunkState,
  type StreamingRingRadii,
} from "@toyart/world";
import { findPlayerCharacter } from "../net/realtime_glue.ts";
import { criticalStoreOf } from "../critical/critical_runtime.ts";
import type {
  GameOpenWorldFacade,
  OpenWorldChunkInfo,
  TerrainBrushInput,
} from "../open_world/open_world_types.ts";

/** One Chunk as the editor's World Map sees it. */
export interface EditorChunkInfoData {
  readonly key: ChunkKey;
  readonly state: ChunkState;
  readonly stalled: boolean;
  readonly failed: boolean;
  readonly editOps: number;
}

/** The answer of {@link EngineEditorOpenWorld.editTerrain}. */
export interface EditorTerrainEditResult {
  readonly ok: boolean;
  readonly code: string;
  readonly key: string;
  /** The error's String Table text; absent when ok. */
  readonly text?: string;
}

/** `EditorHost.openWorld` as the engine builds it. */
export interface EngineEditorOpenWorld {
  readonly active: boolean;
  readonly worldId: string;
  center(): ChunkKey;
  chunks(out?: EditorChunkInfoData[]): EditorChunkInfoData[];
  onChange(listener: () => void): () => void;
  teleport(position: Readonly<Vec3>): void;
  editTerrain(brush: TerrainBrushInput): Promise<EditorTerrainEditResult>;
  heightAt(x: number, z: number): number | null;
  materialsAt(x: number, z: number): readonly string[];
  readonly rings: StreamingRingRadii;
  playerPosition(): Readonly<Vec3> | null;
}

/** What the seam reads; {@link editorOpenWorldSource} wires it to a Game. */
export interface EditorOpenWorldSource {
  readonly openWorld: GameOpenWorldFacade;
  /** The Room's Game World id, or null outside a Room. */
  worldId(): string | null;
  /** The Chunk's terrain with its edits, or undefined without one. */
  terrainOf(key: ChunkKey): TerrainField | undefined;
  /** `game.actions.localize`. */
  localize(error: GameErrorInfo): string;
  /** World Position of the focus (the local Player Character by default), or null. */
  focusPosition(): Readonly<Vec3> | null;
}

/** The Game members {@link editorOpenWorldSource} reads. */
export interface EditorOpenWorldGame {
  readonly world: World;
  readonly openWorld: GameOpenWorldFacade;
  readonly room: { readonly worldId: string | null };
  readonly actions: { localize(error: GameErrorInfo): string };
}

/** The `editLayers` store member the seam uses (registered by the net plugin in M13). */
interface EditedTerrainReader {
  editedTerrain(key: ChunkKey, terrain: TerrainField): TerrainField;
}

/** The Edit Layer store of `world`, or null when the Game has none. */
function editLayersOf(world: World): EditedTerrainReader | null {
  if (!world.registry.resources().some((resource) => resource.name === "editLayers")) return null;
  const resource = (world as unknown as { resource(name: string): unknown }).resource("editLayers");
  return resource as EditedTerrainReader;
}

/** The terrain of a Chunk's Critical Data, its Edit Layer applied when there is one. */
function editedTerrainOf(world: World, data: CriticalChunk, key: ChunkKey): TerrainField {
  const terrain = findOutput(data, "terrain")!.data;
  const layers = editLayersOf(world);
  if (layers === null) return terrain;
  try {
    return layers.editedTerrain(key, terrain);
  } catch {
    return terrain; // a store without that Chunk (or not implemented yet): the generated terrain
  }
}

/** Wires {@link EditorOpenWorldSource} to `game`. */
export function editorOpenWorldSource(game: EditorOpenWorldGame): EditorOpenWorldSource {
  const { world } = game;
  return {
    openWorld: game.openWorld,
    worldId: () => game.room.worldId,
    terrainOf(key) {
      const data = criticalStoreOf(world)?.get(key);
      if (data === undefined || findOutput(data, "terrain") === undefined) return undefined;
      return editedTerrainOf(world, data, key);
    },
    localize: (error) => game.actions.localize(error),
    focusPosition() {
      const id = game.openWorld.focus ?? findPlayerCharacter(world);
      const position = id === null ? undefined : world.get(id)?.transform?.position;
      return position === undefined ? null : { x: position.x, y: position.y, z: position.z };
    },
  };
}

/** The World Map's view of a Chunk. */
function chunkInfo(info: OpenWorldChunkInfo): EditorChunkInfoData {
  return {
    key: info.key,
    state: info.state,
    stalled: info.stalled,
    failed: info.data === "failed" || info.data === "refused",
    editOps: info.editOps,
  };
}

/** Builds `EditorHost.openWorld` over `source`. */
export function createEditorOpenWorld(source: EditorOpenWorldSource): EngineEditorOpenWorld {
  const { openWorld } = source;
  const scratch: OpenWorldChunkInfo[] = [];
  const terrainAt = (x: number, z: number) => {
    const key = chunkKeyOf({ x, z });
    const terrain = source.terrainOf(key);
    return terrain === undefined ? null : { key, terrain };
  };
  return {
    get active() {
      return openWorld.active;
    },
    get worldId() {
      return source.worldId() ?? "";
    },
    get rings() {
      return openWorld.rings;
    },
    center: () => openWorld.center,
    chunks(out = []) {
      out.length = 0;
      for (const info of openWorld.chunks(scratch)) out.push(chunkInfo(info));
      return out;
    },
    onChange: (listener) => openWorld.onChunk(() => listener()),
    teleport: (position) => openWorld.teleport(position),
    async editTerrain(brush) {
      try {
        const outcome = await openWorld.editTerrain(brush);
        if (outcome.ok) return { ok: true, code: "", key: "" };
        const text = source.localize({ code: outcome.code, key: outcome.key, params: {} });
        return { ok: false, code: outcome.code, key: outcome.key, text };
      } catch (error) {
        const code = isToyArtError(error) ? error.code : "";
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, code, key: "", text: message.split("\n", 1)[0] };
      }
    },
    heightAt(x, z) {
      const found = terrainAt(x, z);
      if (found === null) return null;
      const localX = x - found.key.x * CHUNK_SIZE_M;
      const localZ = z - found.key.z * CHUNK_SIZE_M;
      return terrainHeightAt(found.terrain, localX, localZ);
    },
    materialsAt(x, z) {
      return terrainAt(x, z)?.terrain.materialNames ?? [];
    },
    playerPosition: () => source.focusPosition(),
  };
}
