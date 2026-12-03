/**
 * Chunk activation units against Edit Layer changes and quick returns (M13 §8.2, §8.4):
 * `rebuild` and `relayer` swap a simulate Chunk's colliders inside one unit, so no Tick runs
 * without them; a layer change updates Kit Grids in place and keeps the Recipe Entity; a Chunk that
 * comes back before its `unload` unit ran is wanted again.
 */

import { assert, assertEquals } from "@std/assert";
import type { Entity } from "@toyart/core";
import type { HeadlessGame } from "../../mod.ts";
import { openWorldChunk, openWorldTestGame } from "./test_support.ts";

/** The Chunk's Entity of `kind` (an Edit Layer Kit Grid for "kitGrid", not a layout one). */
function chunkEntity(game: HeadlessGame, x: number, z: number, kind: string): Entity | undefined {
  return game.world.entities.find((e) =>
    e.name?.value === `chunk ${x},${z} ${kind}` &&
    (kind !== "kitGrid" || e.criticalInput === undefined)
  );
}

const HEDGE = "kit.hedge|2000|500";

function terrainOf(game: HeadlessGame): Entity | undefined {
  return chunkEntity(game, 0, 0, "terrain");
}

async function simulatingRig() {
  const rig = await openWorldTestGame({
    openWorld: { rings: { simulate: 0, render: 1, lowDetail: 2 } },
  });
  const focus = rig.game.world.spawn({ transform: { position: { x: 32, y: 0, z: 32 } } });
  rig.game.openWorld.focus = focus.id;
  rig.game.step(1);
  rig.stores.setLayer(
    { x: 0, z: 0 },
    1,
    new Map([[HEDGE, [
      { x: 1, y: 0, z: 2, piece: "auto", rotation: 0 },
    ]]]),
  );
  rig.store.set(openWorldChunk(0, 0));
  rig.game.step(1);
  rig.game.step(1);
  assertEquals(rig.game.openWorld.chunk({ x: 0, z: 0 })?.state, "simulate");
  return { ...rig, focus };
}

/** Asserts after every Frame (so before every next Tick) that (0, 0) keeps its heightfield. */
function stepKeepingColliders(game: HeadlessGame, count: number): void {
  for (let i = 0; i < count; i++) {
    game.step(1);
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.colliders, true, `Frame ${i}`);
    assert(chunkEntity(game, 0, 0, "terrain") !== undefined, `heightfield in Frame ${i}`);
  }
}

Deno.test("an Edit Layer op on a simulate Chunk never leaves a Tick without its colliders", async () => {
  const { game, stores } = await simulatingRig();
  try {
    const recipe = chunkEntity(game, 0, 0, "levelRecipe")!;
    assert(recipe !== undefined && terrainOf(game) !== undefined);
    const grid = chunkEntity(game, 0, 0, "kitGrid")!;
    const terrain = chunkEntity(game, 0, 0, "terrain")!;
    for (let version = 2; version <= 6; version++) {
      const deltas = new Int32Array(25).fill(version * 10); // a brush every Frame
      stores.setLayer(
        { x: 0, z: 0 },
        version,
        new Map([[HEDGE, [
          { x: 1, y: 0, z: 2, piece: "auto", rotation: 0 },
          { x: version, y: 0, z: 2, piece: "auto", rotation: 0 },
        ]]]),
        deltas,
      );
      stepKeepingColliders(game, 1);
    }
    assertEquals(chunkEntity(game, 0, 0, "levelRecipe"), recipe, "the Recipe Entity stays");
    assertEquals(chunkEntity(game, 0, 0, "kitGrid"), grid, "the Kit Grid changes in place");
    assertEquals(grid.kitGrid!.cells.length, 2);
    assertEquals(grid.streamedChunk?.detail, "simulate");
    assert(chunkEntity(game, 0, 0, "terrain") !== terrain, "the heightfield was rebuilt");
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.editSeq, 6);

    stores.setLayer({ x: 0, z: 0 }, 7); // the reset: no Kit cells left
    stepKeepingColliders(game, 1);
    assertEquals(chunkEntity(game, 0, 0, "kitGrid"), undefined, "an emptied key despawns");
  } finally {
    game.stop();
  }
});

Deno.test("new Critical Data on a simulate Chunk swaps content and colliders in one Frame", async () => {
  const { game, store } = await simulatingRig();
  try {
    const recipe = chunkEntity(game, 0, 0, "levelRecipe")!;
    store.set(openWorldChunk(0, 0, 2));
    stepKeepingColliders(game, 3);
    assert(chunkEntity(game, 0, 0, "levelRecipe") !== recipe, "rebuilt");
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.revision, 2);
    assertEquals(chunkEntity(game, 0, 0, "kitGrid")?.streamedChunk?.detail, "simulate");
  } finally {
    game.stop();
  }
});

Deno.test("a released Chunk that comes back before its unload unit ran is requested again", async () => {
  const { game, link, budget } = await simulatingRig();
  try {
    budget.units = 0; // starve every unit: the old records keep their built state
    game.openWorld.teleport({ x: 32 + 64 * 10, y: 0, z: 32 });
    game.step(1);
    assert(link.releases.flat().some((key) => key.x === 0 && key.z === 0), "released");
    const released = game.openWorld.chunk({ x: 0, z: 0 });
    assertEquals(released?.state, "simulate", "its unload unit has not run");
    assertEquals(released?.data, "none", "released data is not followed any more");

    link.requests.length = 0;
    game.openWorld.teleport({ x: 32, y: 0, z: 32 });
    game.step(1);
    assert(link.requested().includes("0,0:full:now"), link.requested().join(" "));
    budget.units = 1000;
    game.step(1);
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.data, "full");
  } finally {
    game.stop();
  }
});
