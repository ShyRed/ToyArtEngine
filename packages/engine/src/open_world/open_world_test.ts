/**
 * The Open World path in a headless Game (M13 §8): activation only in an Open World Room (TAE9025
 * offline), requests per ring, the activation units (content without colliders, then at most one
 * `colliders` unit per Frame), `streamedChunk` and the `"chunk x,z "` names, Edit Layer Kit Grids
 * colliding only in the simulate ring, dropping and unloading, carried physics time, the sea,
 * `whenSettled`, teleport bounds (TAE9026) and `engine.criticalContent` leaving the Chunks alone.
 */

import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { captureLogs, type Entity, ToyArtError } from "@toyart/core";
import { KIT_GRID_COLLIDER_NAME } from "@toyart/procgen";
import type { HeadlessGame } from "../../mod.ts";
import { CRITICAL_ENTITY_PREFIX } from "../critical/critical_build.ts";
import { openWorldChunk, openWorldTestGame } from "./test_support.ts";

function chunkEntities(game: HeadlessGame, x: number, z: number): Entity[] {
  const prefix = `chunk ${x},${z} `;
  return game.world.entities.filter((e) => e.name?.value.startsWith(prefix));
}

function kindsOf(game: HeadlessGame, x: number, z: number): string[] {
  const prefix = `chunk ${x},${z} `.length;
  return chunkEntities(game, x, z).map((e) => e.name!.value.slice(prefix)).sort();
}

/** Runs `count` Frames of one Tick each (`step(n)` runs n Ticks in one Frame). */
function frames(game: HeadlessGame, count: number): void {
  for (let i = 0; i < count; i++) game.step(1);
}

/** Small rings: 1 simulate Chunk, 8 render Chunks, 16 low-detail Chunks. */
const SMALL = { rings: { simulate: 0, render: 1, lowDetail: 2 } };

async function focusedRig(openWorld: Record<string, unknown> = SMALL) {
  const rig = await openWorldTestGame({ openWorld });
  const focus = rig.game.world.spawn({ transform: { position: { x: 32, y: 0, z: 32 } } });
  rig.game.openWorld.focus = focus.id;
  return { ...rig, focus };
}

Deno.test("offline, an Open World Level logs TAE9025 once and streams nothing", async () => {
  const logs = captureLogs();
  const { game } = await openWorldTestGame({ openWorld: SMALL, link: null });
  try {
    frames(game, 3);
    assertEquals(game.openWorld.active, false);
    assertEquals(logs.records.filter((r) => r.code === "TAE9025").length, 1);
    assertEquals(game.openWorld.chunks(), []);
    await game.openWorld.whenSettled();
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("the rings request full Chunks now and ahead, low Chunks ahead", async () => {
  const { game, link } = await focusedRig();
  try {
    game.step(1);
    assertEquals(game.openWorld.active, true);
    assertEquals(game.openWorld.rings, { simulate: 0, render: 1, lowDetail: 2 });
    const requested = link.requested();
    assertEquals(requested.filter((r) => r.endsWith(":full:now")), ["0,0:full:now"]);
    assertEquals(requested.filter((r) => r.endsWith(":full:ahead")).length, 8);
    assertEquals(requested.filter((r) => r.endsWith(":low:ahead")).length, 16);
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.data, "requested");
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.desired, "simulate");
    assertEquals(game.openWorld.center, { x: 0, z: 0 });
  } finally {
    game.stop();
  }
});

Deno.test("losing the Room releases every Chunk, farthest first, so the near ones stay cached", async () => {
  const { game, link } = await focusedRig();
  try {
    game.step(1);
    link.info = null; // the session is gone (e.g. a server restart)
    game.step(1);
    assertEquals(game.openWorld.active, false);
    const released = link.releases.flat();
    assertEquals(released.length, 25);
    const ring = (key: { x: number; z: number }) => Math.max(Math.abs(key.x), Math.abs(key.z));
    assertEquals(released.map(ring), [...released.map(ring)].sort((a, b) => b - a));
    assertEquals(released.at(-1), { x: 0, z: 0 });
  } finally {
    game.stop();
  }
});

Deno.test("full data builds content, then colliders, at most one colliders unit per Frame", async () => {
  const { game, store, budget } = await focusedRig({
    rings: { simulate: 1, render: 1, lowDetail: 1 },
  });
  try {
    game.step(1);
    store.set(openWorldChunk(0, 0));
    store.set(openWorldChunk(1, 0));
    store.set(openWorldChunk(0, 1));
    game.step(1);
    assertEquals(kindsOf(game, 0, 0), ["kitGrid", "kitGrid", "levelRecipe", "object"]);
    const recipe = chunkEntities(game, 0, 0).find((e) => e.recipe !== undefined)!;
    assertEquals(recipe.streamedChunk, { x: 0, z: 0, detail: "render" });
    assertEquals(recipe.criticalInput, {
      chunkX: 0,
      chunkZ: 0,
      revision: 1,
      detail: "full",
      lod: 0,
    });
    assertEquals(recipe.transform!.position, { x: 32, y: 0, z: 32 });
    assertEquals(recipe.uid, undefined, "never saved");
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.state, "render");
    game.step(1);
    const withColliders = () => game.openWorld.chunks().filter((c) => c.colliders).length;
    assertEquals(withColliders(), 1, "one colliders unit per Frame");
    assertEquals(kindsOf(game, 0, 0).filter((k) => k !== "kitGrid"), [
      "levelRecipe",
      "object",
      "object",
      "object",
      "terrain",
      "wall",
    ]);
    for (const entity of chunkEntities(game, 0, 0)) {
      assertEquals(entity.streamedChunk?.detail, "simulate", "content follows the built state");
    }
    frames(game, 2);
    assertEquals(withColliders(), 3);
    assertEquals(game.openWorld.stats().chunks.simulate, 3);
    assert(budget.carried.length > 0, "every Frame's budget began with the carried physics time");
    assertEquals(
      game.world.entities.filter((e) => e.name?.value.startsWith(CRITICAL_ENTITY_PREFIX)).length,
      0,
      "engine.criticalContent leaves the Open World's Chunks alone",
    );
  } finally {
    game.stop();
  }
});

Deno.test("Edit Layer Kit Grids collide only while their Chunk simulates", async () => {
  const { game, store, stores, focus } = await focusedRig();
  try {
    stores.setLayer(
      { x: 0, z: 0 },
      3,
      new Map([["kit.hedge|2000|500", [
        { x: 1, y: 0, z: 2, piece: "auto", rotation: 0 },
      ]]]),
    );
    stores.setLayer(
      { x: 1, z: 0 },
      1,
      new Map([["kit.hedge|2000|500", [
        { x: 0, y: 0, z: 0, piece: "auto", rotation: 0 },
      ]]]),
    );
    game.step(1);
    store.set(openWorldChunk(0, 0));
    store.set(openWorldChunk(1, 0));
    frames(game, 3);
    const grids = game.world.entities.filter((e) =>
      e.kitGrid !== undefined && e.criticalInput === undefined && e.streamedChunk !== undefined
    );
    assertEquals(grids.length, 2);
    const home = grids.find((g) => g.streamedChunk!.x === 0)!;
    assertEquals(home.kitGrid!.cellSize, 2);
    assertEquals(home.kitGrid!.layerHeight, 0.5);
    assertEquals(home.transform!.position, { x: 1, y: 0, z: 1 });
    assertEquals(home.streamedChunk!.detail, "simulate");
    assertEquals(grids.find((g) => g.streamedChunk!.x === 1)!.streamedChunk!.detail, "render");
    const colliders = () =>
      game.world.entities.filter((e) => e.name?.value === KIT_GRID_COLLIDER_NAME).length;
    assertEquals(colliders(), 1, "only the simulate Chunk's grid collides");
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.editOps, 3);

    focus.transform.position.x = 96; // Chunk (1, 0) simulates now, (0, 0) renders
    frames(game, 3);
    assertEquals(home.streamedChunk!.detail, "render");
    assertEquals(colliders(), 1, "the other grid collides now");
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.colliders, false);
  } finally {
    game.stop();
  }
});

Deno.test("leaving the rings drops content and unloads; a new revision rebuilds", async () => {
  const { game, store, link, focus } = await focusedRig();
  try {
    game.step(1);
    store.set(openWorldChunk(0, 0));
    frames(game, 2);
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.state, "simulate");
    const before = chunkEntities(game, 0, 0);
    store.set(openWorldChunk(0, 0, 2));
    game.step(1);
    assert(chunkEntities(game, 0, 0).every((e) => !before.includes(e)), "rebuilt");
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.revision, 2);
    game.step(1);
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.state, "simulate", "colliders again");

    focus.transform.position.x = 32 + 64 * 2; // (0, 0) is low detail now
    game.step(1);
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.desired, "lowDetail");
    frames(game, 3);
    assertEquals(kindsOf(game, 0, 0), ["lowTerrain"], "the low terrain from the full data");
    const low = chunkEntities(game, 0, 0)[0];
    assertEquals(low.criticalInput?.detail, "low");
    assertEquals(low.streamedChunk?.detail, "low");

    focus.transform.position.x = 32 + 64 * 10;
    frames(game, 2);
    assertEquals(chunkEntities(game, 0, 0), []);
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 }), null, "forgotten");
    assert(link.releases.flat().some((key) => key.x === 0 && key.z === 0), "released");
  } finally {
    game.stop();
  }
});

Deno.test("a body in a Chunk leaving the simulate ring is frozen until it simulates again", async () => {
  const { game, store, focus } = await focusedRig({
    rings: { simulate: 0, render: 2, lowDetail: 2 },
  });
  try {
    game.step(1);
    store.set(openWorldChunk(0, 0));
    store.set(openWorldChunk(1, 0));
    frames(game, 3);
    const crate = game.world.spawn({
      transform: { position: { x: 20, y: 5, z: 20 } },
      rigidBody: { kind: "dynamic" },
      collider: { shape: { kind: "box" } },
    });
    game.step(5);
    focus.transform.position.x = 96;
    frames(game, 2);
    const y = crate.transform.position.y;
    game.step(30);
    assert(Math.abs(crate.transform.position.y - y) < 1e-3, "frozen while (0, 0) renders only");
    focus.transform.position.x = 32;
    frames(game, 40);
    assert(crate.transform.position.y < y - 0.05, "falls again once (0, 0) simulates");
  } finally {
    game.stop();
  }
});

Deno.test("whenSettled waits for every simulate and render Chunk; a sea follows seaLevel", async () => {
  const { game, store } = await focusedRig({ ...SMALL, seaLevel: -2 });
  try {
    game.step(1);
    let settled = false;
    const waiting = game.openWorld.whenSettled().then(() => (settled = true));
    for (let x = -1; x <= 1; x++) {
      for (let z = -1; z <= 1; z++) store.set(openWorldChunk(x, z));
    }
    for (let i = 0; i < 6 && !settled; i++) {
      game.step(1);
      await Promise.resolve();
    }
    await waiting;
    assertEquals(game.openWorld.stats().chunks.simulate, 1);
    assertEquals(game.openWorld.stats().chunks.render, 8);
    const sea = game.world.entities.find((e) => e.name?.value === "sea")!;
    assertEquals(sea.transform!.position.y, -2);
    assertEquals(sea.water?.followCamera, true);
    assertEquals(sea.water?.size, 2 * 3 * 64);
    await assertRejects(
      () => {
        store.set(openWorldChunk(0, 0, 2));
        game.step(1); // the rebuild drops the colliders for a Frame
        return game.openWorld.whenSettled({ timeoutMs: 1 });
      },
      Error,
      "timed out",
    );
  } finally {
    game.stop();
  }
});

Deno.test("teleport outside the bounds throws TAE9026; inside it resets the rings", async () => {
  const bounds = { minX: -2, minZ: -2, maxX: 2, maxZ: 2 };
  const { game, link } = await focusedRig({ ...SMALL, bounds });
  try {
    game.step(1);
    assertEquals(game.openWorld.bounds, bounds);
    const error = assertThrows(() => game.openWorld.teleport({ x: 500, y: 0, z: 0 }), ToyArtError);
    assertEquals(error.code, "TAE9026");
    link.requests.length = 0;
    game.openWorld.teleport({ x: 150, y: 0, z: -100 });
    await assertRejects(
      () => game.openWorld.whenSettled({ timeoutMs: 1 }),
      Error,
      "timed out",
      "a teleport not streamed yet is not settled",
    );
    game.step(1);
    assertEquals(game.openWorld.center, { x: 2, z: -2 });
    assert(link.requested().includes("2,-2:full:now"));
    assert(
      link.requested().every((r) => Number(r.split(",")[0]) <= 2),
      "nothing outside the bounds is requested",
    );
  } finally {
    game.stop();
  }
});

Deno.test("refused and failed Chunks are flagged, flushed once per Frame, and requested again when the centre moves", async () => {
  const { game, link, focus, store } = await focusedRig();
  try {
    game.step(1);
    assertEquals(link.flushes, 1);
    link.refused.add("1,0");
    store.fail({ x: 1, z: 1 }, "TAE8959", "generation failed");
    game.step(1);
    assertEquals(game.openWorld.chunk({ x: 1, z: 0 })?.data, "refused");
    assertEquals(game.openWorld.chunk({ x: 1, z: 1 })?.data, "failed");
    assertEquals(link.flushes, 2);
    link.requests.length = 0;

    focus.transform!.position = { x: 32 + 64 + 20, y: 0, z: 32 }; // Past the 16 m hysteresis of Chunk (1, 0).
    game.step(1);
    assertEquals(game.openWorld.center, { x: 1, z: 0 });
    assert(link.clears >= 2, "refusals cleared on the centre move");
    assert(link.requested().includes("1,0:full:now"), link.requested().join(" "));
    assertEquals(game.openWorld.chunk({ x: 1, z: 0 })?.data, "requested");
    assert(link.requested().includes("1,1:full:ahead"), "the failed Chunk is asked for again");
  } finally {
    game.stop();
  }
});

Deno.test("render-ring Chunks two or more Chunks from the centre draw with Chunk LOD 1", async () => {
  const { game, store } = await focusedRig({ rings: { simulate: 0, render: 2, lowDetail: 3 } });
  try {
    game.step(1);
    store.set(openWorldChunk(0, 0));
    store.set(openWorldChunk(1, 0));
    store.set(openWorldChunk(2, 0));
    frames(game, 4);
    const lodOf = (x: number) =>
      chunkEntities(game, x, 0).find((e) => e.recipe !== undefined)?.criticalInput?.lod;
    assertEquals([lodOf(0), lodOf(1), lodOf(2)], [0, 0, 1]);
  } finally {
    game.stop();
  }
});
