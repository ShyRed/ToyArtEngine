/**
 * Helpers on one Open World Chunk's runtime Entities that need no generation code (M13 §8.2, §8.4):
 * despawning a part, freezing the locally simulated dynamic bodies in a Chunk that leaves the
 * simulate ring (and releasing owned networked non-character Entities there), and unfreezing them
 * when its colliders are back.
 *
 * Internal module.
 *
 * @module
 */

import { type Entity, getLogger, type World } from "@toyart/core";
import { freezeBody } from "@toyart/physics";
import { CHUNK_SIZE_M, type ChunkKey } from "@toyart/world";
import { realtimeGlueOf } from "../net/realtime_glue.ts";
import type { ChunkEntities, ChunkRecord, OpenWorldRuntime } from "./open_world_runtime.ts";

/** Despawns one part's Entities and resets its counts. */
export function despawnPart(world: World, part: ChunkEntities): void {
  for (const entity of part.entities) {
    if (world.get(entity.id) === entity) world.despawn(entity);
  }
  part.entities.length = 0;
  part.recipeEntity = null;
  part.colliders = 0;
  part.objects = 0;
}

/** Despawns a Chunk's full content: its Recipe Entity and proxies' visuals, and its Kit Grids. */
export function despawnContent(world: World, record: ChunkRecord): void {
  despawnPart(world, record.content);
  despawnPart(world, record.kitGrids);
  record.kitGridByKey.clear();
}

/** Despawns everything of a Chunk (the `unload` unit and deactivation). */
export function clearChunkEntities(world: World, record: ChunkRecord): void {
  despawnPart(world, record.colliders);
  despawnContent(world, record);
  despawnPart(world, record.low);
  record.collidersBuilt = false;
  record.collidersLayerVersion = -1;
  record.contentData = null;
  record.contentLayerVersion = -1;
  record.lowSummary = null;
}

/** True when the World Position (x, z) lies in the record's Chunk. */
function inChunk(record: ChunkRecord, x: number, z: number): boolean {
  return Math.floor(x / CHUNK_SIZE_M) === record.key.x &&
    Math.floor(z / CHUNK_SIZE_M) === record.key.z;
}

/**
 * Freezes every locally simulated dynamic body in the Chunk and releases the owned networked
 * non-character Entities there (the server keeps their last accepted state, §8.4).
 */
export function freezeChunkBodies(
  world: World,
  runtime: OpenWorldRuntime,
  record: ChunkRecord,
): void {
  const bodies = world.query({ with: ["rigidBody", "transform"] }).entities;
  const room = realtimeGlueOf(world)?.room;
  for (let i = 0; i < bodies.length; i++) {
    const entity = bodies[i];
    if (entity.rigidBody.kind !== "dynamic" || entity.netRemote !== undefined) continue;
    if (entity.streamedChunk !== undefined) continue;
    const position = entity.transform.position;
    if (!inChunk(record, position.x, position.z)) continue;
    if (freezeBody(world, entity.id, true)) runtime.frozen.set(entity.id, record.id);
    if (
      room !== undefined && room.status !== "offline" && entity.networked !== undefined &&
      entity.characterController === undefined
    ) {
      room.releaseOwnership(entity.id).catch((error: unknown) =>
        getLogger("engine").debug(
          `releaseOwnership on leaving the simulate ring failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        )
      );
    }
  }
}

/** Unfreezes the bodies frozen for the Chunk (its colliders exist again). */
export function unfreezeChunkBodies(
  world: World,
  runtime: OpenWorldRuntime,
  record: ChunkRecord,
): void {
  if (runtime.frozen.size === 0) return;
  for (const [entity, chunk] of runtime.frozen) {
    if (chunk !== record.id) continue;
    runtime.frozen.delete(entity);
    if (world.get(entity) !== undefined) freezeBody(world, entity, false);
  }
}

/** Sets `streamedChunk.detail` of the Chunk's content (Kit Grids collide only in "simulate"). */
export function setContentDetail(record: ChunkRecord, detail: "render" | "simulate"): void {
  setPartDetail(record.content.entities, detail);
  setPartDetail(record.kitGrids.entities, detail);
}

function setPartDetail(entities: readonly Entity[], detail: "render" | "simulate"): void {
  for (let i = 0; i < entities.length; i++) {
    const marker = entities[i].streamedChunk;
    if (marker !== undefined && marker.detail !== detail) marker.detail = detail;
  }
}

/**
 * Chunk LOD (M13 §10.2, WLD-10): the content's Recipe Entity runs with mesh lod 1 (and half its
 * decor) in the render ring at distance 2 or more from the ring centre, else lod 0. Render
 * regenerates when the lod changes.
 */
export function setContentLod(record: ChunkRecord, center: ChunkKey): void {
  const input = record.content.recipeEntity?.criticalInput;
  if (input === undefined) return;
  const distance = Math.max(Math.abs(record.key.x - center.x), Math.abs(record.key.z - center.z));
  const lod = record.desired === "render" && distance >= CHUNK_LOD_DISTANCE ? 1 : 0;
  if (input.lod !== lod) input.lod = lod;
}

/** Ring distance from which render-ring Chunks draw with Chunk LOD 1 (TUNED). */
export const CHUNK_LOD_DISTANCE = 2;
