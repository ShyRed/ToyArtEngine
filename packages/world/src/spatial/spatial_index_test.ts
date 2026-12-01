/**
 * WLD-13 (M10 contract §7.2): `SpatialIndex` insert, move, delete and queries (`near` by exact
 * distance, nearest first; `inChunk`), and the `world.spatialIndex` System keeping the Resource in
 * step with root Entities that have `networked` or `netEntity`.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import {
  createSimulation,
  defineComponent,
  definePlugin,
  type EntityId,
  isToyArtError,
} from "@toyart/core";
import { createAssetsPlugin } from "@toyart/assets";
import { createWorldPlugin } from "../world_plugin.ts";
import { chunkKeyId } from "../chunks/chunk_key.ts";
import { SpatialIndex } from "./spatial_index.ts";

const id = (n: number) => n as EntityId;

Deno.test("near returns Entities within the radius by exact distance, nearest first", () => {
  const index = new SpatialIndex();
  index.set(id(1), { x: 0, y: 0, z: 0 });
  index.set(id(2), { x: 3, y: 0, z: 4 }); // 5 m
  index.set(id(3), { x: 1, y: 1, z: 0 }); // 1.41 m
  index.set(id(4), { x: 30, y: 0, z: 0 });
  index.set(id(5), { x: 0, y: 6, z: 0 }); // 6 m: y counts
  assertEquals(index.near({ x: 0, y: 0, z: 0 }, 5), [1, 3, 2]);
  assertEquals(index.near({ x: 0, y: 0, z: 0 }, 4.99), [1, 3]);
  assertEquals(index.near({ x: 29, y: 0, z: 0 }, 2), [4]);
  // Out arrays are cleared and reused; a huge radius scans everything.
  const out = [id(99)];
  assertEquals(index.near({ x: 0, y: 0, z: 0 }, 1e6, out), [1, 3, 2, 5, 4]);
  assertEquals(index.near({ x: 0, y: 0, z: 0 }, -1), []);
  assertEquals(index.size, 5);
});

Deno.test("moves across cells and Chunks update every query; delete forgets", () => {
  const index = new SpatialIndex({ cellSize: 4 });
  index.set(id(1), { x: 10, y: 0, z: 10 });
  assertEquals(index.inChunk({ x: 0, z: 0 }), [1]);
  index.set(id(1), { x: 70, y: 0, z: -1 });
  assertEquals(index.inChunk({ x: 0, z: 0 }), []);
  assertEquals(index.inChunk({ x: 1, z: -1 }), [1]);
  const entry = index.get(id(1))!;
  assertEquals([entry.entity, entry.chunkId], [id(1), chunkKeyId({ x: 1, z: -1 })]);
  assertEquals(index.near({ x: 10, y: 0, z: 10 }, 5), []);
  assertEquals(index.near({ x: 69, y: 0, z: -1 }, 2), [1]);
  index.delete(id(1));
  index.delete(id(1));
  assertEquals([index.size, index.has(id(1)), index.inChunk({ x: 1, z: -1 })], [0, false, []]);
});

Deno.test("retainWhere drops the rest; bad options and positions throw", () => {
  const index = new SpatialIndex();
  for (let i = 1; i <= 6; i++) index.set(id(i), { x: i, y: 0, z: 0 });
  index.retainWhere((entity) => entity % 2 === 0);
  assertEquals(index.near({ x: 0, y: 0, z: 0 }, 100), [2, 4, 6]);
  assertThrows(() => new SpatialIndex({ cellSize: 0 }), RangeError);
  const error = assertThrows(() => index.set(id(9), { x: NaN, y: 0, z: 0 }));
  assertEquals(isToyArtError(error, "TAE7501"), true);
  index.clear();
  assertEquals(index.size, 0);
});

Deno.test("world.spatialIndex indexes root Entities with networked or netEntity", async () => {
  const Networked = defineComponent("networked", { doc: "Test stand-in.", fields: {} });
  const NetEntity = defineComponent("netEntity", { doc: "Test stand-in.", fields: {} });
  const simulation = createSimulation({
    plugins: [
      createAssetsPlugin({
        manifest: { type: "assetManifest", formatVersion: 1, importer: 1, assets: {} } as never,
        source: { description: "none", fetch: () => Promise.reject(new Error("no files")) },
      }),
      createWorldPlugin(),
      definePlugin({ name: "spatialTest", components: [Networked, NetEntity] }),
    ],
  });
  await simulation.load();
  try {
    const world = simulation.world;
    const a = world.spawn(
      { transform: { position: { x: 1, y: 0, z: 0 } }, networked: {} } as never,
    );
    const b = world.spawn(
      { transform: { position: { x: 2, y: 0, z: 0 } }, netEntity: {} } as never,
    );
    world.spawn({ transform: { position: { x: 1.5, y: 0, z: 0 } } }); // neither: not indexed
    const child = world.spawn(
      { transform: {}, networked: {}, parent: { entity: a.id } } as never,
    );
    simulation.step(1);
    const index = world.resource("spatialIndex");
    assertEquals(index.near({ x: 0, y: 0, z: 0 }, 10), [a.id, b.id]);
    assertEquals(index.has(child.id), false);

    a.transform.position.x = 5;
    world.remove(b, "netEntity" as never);
    simulation.step(1);
    assertEquals(index.near({ x: 0, y: 0, z: 0 }, 10), [a.id]);
    assertEquals(index.near({ x: 5, y: 0, z: 0 }, 0.1), [a.id]);
    world.despawn(a);
    simulation.step(1);
    assertEquals(index.size, 0);
  } finally {
    simulation.dispose();
  }
});
