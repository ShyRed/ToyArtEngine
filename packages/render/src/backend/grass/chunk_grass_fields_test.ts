/**
 * Open World Grass Fields (REN-38, §12.2): a Chunk is held while any full-detail `criticalInput`
 * Entity names it, low-detail markers hold nothing, and a World without Critical Data builds no
 * source.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createSimulation, type EntityId } from "@toyart/core";
import type { GrassFieldSource } from "./grass_field_source.ts";
import { ChunkGrassFields } from "./chunk_grass_fields.ts";

const id = (n: number) => n as unknown as EntityId;

Deno.test("ChunkGrassFields: a Chunk is held by its full-detail users only", () => {
  const chunks = new ChunkGrassFields();
  chunks.addUser(id(1), { chunkX: 0, chunkZ: 0 });
  chunks.addUser(id(2), { chunkX: 0, chunkZ: 0, detail: "full" });
  chunks.addUser(id(3), { chunkX: 1, chunkZ: 0, detail: "low" });
  assertEquals(chunks.removeUser(id(3)), false, "a low-detail marker held nothing");
  assertEquals(chunks.removeUser(id(1)), false, "another user still holds the Chunk");
  assertEquals(chunks.removeUser(id(2)), false, "the Chunk had no source yet");
  assertEquals(chunks.removeUser(id(2)), false, "removing twice is harmless");
});

Deno.test("ChunkGrassFields: without Critical Data nothing is built", () => {
  const chunks = new ChunkGrassFields();
  chunks.addUser(id(1), { chunkX: 0, chunkZ: 0 });
  const world = createSimulation({ plugins: [] }).world;
  assertEquals(chunks.update(world), false);
  const out: GrassFieldSource[] = [];
  chunks.collect(out);
  assertEquals(out, []);
});
