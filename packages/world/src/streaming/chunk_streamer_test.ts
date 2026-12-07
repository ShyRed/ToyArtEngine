/**
 * Streaming Rings (M13 §5, WLD-09, WLD-18): ring centre hysteresis, desired states, transition
 * ordering, bounds and the soft border.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { type ChunkState, ChunkStreamer, type ChunkTransition } from "./chunk_streamer.ts";
import { RING_HYSTERESIS_M, RingCenter } from "./ring_center.ts";

const RANK: Record<ChunkState, number> = { unloaded: 0, lowDetail: 1, render: 2, simulate: 3 };

function at(x: number, z: number) {
  return { x, y: 0, z };
}

/** Copies the first count transitions (the streamer reuses the objects). */
function copy(out: ChunkTransition[], count: number) {
  return out.slice(0, count).map((t) => ({ x: t.key.x, z: t.key.z, from: t.from, to: t.to }));
}

Deno.test("RingCenter moves only once the position is more than 16 m outside its Chunk", () => {
  const center = new RingCenter();
  assertEquals(RING_HYSTERESIS_M, 16);
  assert(center.update({ x: 10, z: 10 }), "the first update places the centre");
  assertEquals(center.key, { x: 0, z: 0 });
  assertEquals(center.update({ x: 64 + 15.9, z: 10 }), false);
  assertEquals(center.update({ x: -15.9, z: -16 }), false);
  assertEquals(center.key, { x: 0, z: 0 });
  assert(center.update({ x: 64 + 16.1, z: 10 }));
  assertEquals(center.key, { x: 1, z: 0 });
  // Walking back along the border keeps the new centre.
  assertEquals(center.update({ x: 60, z: 10 }), false);
  assertEquals(center.key, { x: 1, z: 0 });
  center.reset({ x: -1000, z: 5000 });
  assertEquals(center.key, { x: -16, z: 78 });
  assertThrows(() => new RingCenter(-1), RangeError);
});

Deno.test("the first update loads every ring: simulate, then render, then lowDetail, by distance", () => {
  const streamer = new ChunkStreamer();
  const out: ChunkTransition[] = [];
  const count = streamer.update(at(32, 32), out);
  assertEquals(count, 13 * 13);
  const list = copy(out, count);
  assertEquals(list[0], { x: 0, z: 0, from: "unloaded", to: "simulate" });
  assertEquals(list.filter((t) => t.to === "simulate").length, 9);
  assertEquals(list.filter((t) => t.to === "render").length, 49 - 9);
  assertEquals(list.filter((t) => t.to === "lowDetail").length, 169 - 49);
  // Ordered by target rank descending, then by distance ascending.
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1];
    const b = list[i];
    const da = Math.max(Math.abs(a.x), Math.abs(a.z));
    const db = Math.max(Math.abs(b.x), Math.abs(b.z));
    assert(RANK[a.to] > RANK[b.to] || (RANK[a.to] === RANK[b.to] && da <= db), `order at ${i}`);
  }
  assertEquals(streamer.stateOf({ x: 1, z: -1 }), "simulate");
  assertEquals(streamer.stateOf({ x: 3, z: 0 }), "render");
  assertEquals(streamer.stateOf({ x: -6, z: 6 }), "lowDetail");
  assertEquals(streamer.stateOf({ x: 7, z: 0 }), "unloaded");
  assertEquals(streamer.update(at(40, 40), out), 0, "no change inside the centre Chunk");
});

Deno.test("moving one Chunk writes upgrades before downgrades and matches stateOf", () => {
  const streamer = new ChunkStreamer({ rings: { simulate: 1, render: 2, lowDetail: 3 } });
  const out: ChunkTransition[] = [];
  streamer.update(at(32, 32), out);
  const before = new Map<string, ChunkState>();
  for (let x = -5; x <= 5; x++) {
    for (let z = -5; z <= 5; z++) before.set(`${x},${z}`, streamer.stateOf({ x, z }));
  }
  assertEquals(streamer.update(at(64 + 15, 32), out), 0, "not within the hysteresis");
  assertEquals(streamer.update(at(64 + 17, 32), out), 2 * (3 + 5 + 7), "each ring edge moves");
  const count = streamer.update(at(64 + 17, 32), out);
  assertEquals(count, 0);
  const moved = new ChunkStreamer({ rings: { simulate: 1, render: 2, lowDetail: 3 } });
  moved.update(at(32, 32), out);
  const n = moved.update(at(64 + 17, 32), out);
  const list = copy(out, n);
  const firstDown = list.findIndex((t) => RANK[t.to] < RANK[t.from]);
  assert(firstDown > 0);
  assert(list.slice(firstDown).every((t) => RANK[t.to] < RANK[t.from]), "downgrades last");
  for (const t of list) {
    assertEquals(before.get(`${t.x},${t.z}`) ?? "unloaded", t.from);
    assertEquals(moved.stateOf({ x: t.x, z: t.z }), t.to);
  }
  assertEquals(moved.center, { x: 1, z: 0 });
});

Deno.test("bounds keep Chunks outside unloaded and clampToBounds keeps 0.5 m inside", () => {
  const bounds = { minX: -1, minZ: 0, maxX: 1, maxZ: 2 };
  const streamer = new ChunkStreamer({ bounds });
  const out: ChunkTransition[] = [];
  const count = streamer.update(at(10, 10), out);
  assertEquals(count, 3 * 3);
  assert(copy(out, count).every((t) => t.x >= -1 && t.x <= 1 && t.z >= 0 && t.z <= 2));
  assertEquals(streamer.stateOf({ x: 0, z: -1 }), "unloaded");
  const position = { x: -500, y: 3, z: 10 };
  assert(streamer.clampToBounds(position));
  assertEquals(position, { x: -63.5, y: 3, z: 10 });
  const corner = { x: 1e6, y: 0, z: 1e6 };
  assert(streamer.clampToBounds(corner));
  assertEquals(corner, { x: 127.5, y: 0, z: 191.5 });
  assertEquals(streamer.clampToBounds({ x: 0, y: 0, z: 1 }), false);
  assertEquals(new ChunkStreamer().clampToBounds({ x: 1e9, y: 0, z: 0 }), false);
});

Deno.test("teleport unloads the old rings and loads the new ones", () => {
  const streamer = new ChunkStreamer({ rings: { simulate: 0, render: 1, lowDetail: 1 } });
  const out: ChunkTransition[] = [];
  streamer.update(at(0, 0), out);
  const count = streamer.teleport(at(20_000, -20_000), out);
  const list = copy(out, count);
  assertEquals(list.filter((t) => t.to === "unloaded").length, 9);
  assertEquals(list.filter((t) => t.from === "unloaded").length, 9);
  assertEquals(list[0], { x: 312, z: -313, from: "unloaded", to: "simulate" });
  assertEquals(streamer.center, { x: 312, z: -313 });
  assertEquals(streamer.stateOf({ x: 0, z: 0 }), "unloaded");
});

Deno.test("setRings (M18 §11) writes the changes around the same centre, then matches stateOf", () => {
  const streamer = new ChunkStreamer({ rings: { simulate: 1, render: 3, lowDetail: 6 } });
  const out: ChunkTransition[] = [];
  assertEquals(new ChunkStreamer().setRings({ simulate: 1, render: 2, lowDetail: 4 }, out), 0);
  streamer.update(at(32, 32), out);
  const count = streamer.setRings({ simulate: 1, render: 2, lowDetail: 4 }, out);
  const list = copy(out, count);
  // render 3 → 2: the d = 3 square (24 Chunks) drops to lowDetail; lowDetail 6 → 4: d = 5 and 6
  // (40 + 48 Chunks) unload.
  assertEquals(list.filter((t) => t.from === "render" && t.to === "lowDetail").length, 24);
  assertEquals(list.filter((t) => t.to === "unloaded").length, 88);
  assertEquals(count, 24 + 88);
  for (const t of list) assertEquals(streamer.stateOf({ x: t.x, z: t.z }), t.to);
  assertEquals(streamer.rings, { simulate: 1, render: 2, lowDetail: 4 });
  // Back up: upgrades only, nearest first.
  const back = copy(out, streamer.setRings({ simulate: 1, render: 3, lowDetail: 6 }, out));
  assertEquals(back.length, 24 + 88);
  assertEquals(back.every((t) => RANK[t.to] > RANK[t.from]), true);
  assertEquals(back[0].to, "render");
  assertEquals(streamer.setRings({ simulate: 1, render: 3, lowDetail: 6 }, out), 0, "no change");
});
