/**
 * Tests of the garden with the Game test kit (`@toyart/engine/testing`): `createTestWorld` starts a
 * headless Game of the Project Definition (its Plugins and content), injects input into Player 1's
 * slot and steps Ticks one by one, so every run is the same. The server half of the kit,
 * `RoomFixture`, tests the server rules in `../../Server.Tests/`.
 *
 * Headless and offline there is no Game server, so no Critical Data: the garden's hedges are not
 * built and the kit's `navMap` stays empty. The first test therefore adds the garden's Walkable Data
 * from `testdata/garden_walkable.json`, which `GardenWalkableTests.cs` keeps equal to what the
 * server generates.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { teleport, type Vec3 } from "@toyart/engine";
import { createWalkableGrid, startDialogue, type WalkableGrid } from "@toyart/engine/kit";
import { createTestWorld, type TestWorld } from "@toyart/engine/testing";
import { gameProject } from "../toyart.project.ts";
import gardenWalkable from "./testdata/garden_walkable.json" with { type: "json" };

/** Where the gardener's `toBed` state walks to (the `point` of that state in the Level). */
const WEST_BED: Vec3 = { x: 23.5, y: 0.5, z: 23.5 };

/** The garden's Walkable Data as a grid for the kit's `navMap` Resource. */
function gardenGrid(): WalkableGrid {
  const { originX, originZ, cellSize, rows } = gardenWalkable;
  const grid = createWalkableGrid({
    originX,
    originZ,
    cellSize,
    width: rows[0].length,
    depth: rows.length,
    fill: 0,
  });
  rows.forEach((row, z) => {
    for (let x = 0; x < row.length; x++) grid.cells[z * row.length + x] = row[x] === "." ? 1 : 0;
  });
  return grid;
}

/** Steps one Tick at a time (letting asset loads finish in between) until `done`; false on timeout. */
async function stepUntil(test: TestWorld, done: () => boolean, maxTicks: number): Promise<boolean> {
  for (let tick = 0; tick < maxTicks && !done(); tick++) {
    test.step(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return done();
}

Deno.test("the gardener walks to the west bed on a path over the garden's Walkable Data", async () => {
  const test = await createTestWorld({ project: gameProject });
  try {
    const navMap = test.world.resource("navMap");
    navMap.add("garden", gardenGrid());
    const gardener = test.world.get(test.entity("gardener"))!;
    let leftThePaths = false;
    let maxZ = 0;
    for (let tick = 0; tick < 60 * 40 && gardener.npcBrain!.state !== "tendBed"; tick++) {
      test.step(1);
      const { x, z } = gardener.transform!.position;
      if (!navMap.isWalkable(x, z)) leftThePaths = true;
      maxZ = Math.max(maxZ, z);
    }

    assertEquals(gardener.npcBrain!.state, "tendBed");
    const at = gardener.transform!.position;
    assert(Math.hypot(at.x - WEST_BED.x, at.z - WEST_BED.z) <= 0.45, JSON.stringify(at));
    assertEquals(leftThePaths, false, "never off the walkable cells");
    assert(maxZ > 24, "went through the gap in the hedge between the shed and the bed");
  } finally {
    await test.dispose();
  }
});

Deno.test("helping the gardener sets the world Flag metGardener offline", async () => {
  const test = await createTestWorld({ project: gameProject });
  try {
    teleport(test.world, test.player(), { x: 41, y: 0.6, z: 23.5 }); // next to the gardener
    test.step(2);
    test.press("interact");
    assert(await stepUntil(test, () => test.events("dialogueStarted").length > 0, 120), "started");
    assertEquals(test.events("dialogueStarted")[0].dialogue, "dialogue.gardener");

    // Headless the open session is driven through its handle (the page shows the choice Screen).
    const session = await startDialogue(test.world, "dialogue.gardener", { slot: 0 });
    assertEquals(session.node, "hello");
    await session.choose("help");

    assertEquals(test.world.resource("flags").get("metGardener"), 1);
    test.step(1); // a Flag written outside a Tick is reported at the next one
    assertEquals(test.events("flagChanged").at(-1)?.name, "metGardener");
  } finally {
    await test.dispose();
  }
});

Deno.test("the gate stays shut without the key and sinks once the key opens it", async () => {
  const test = await createTestWorld({ project: gameProject });
  try {
    const flags = test.world.resource("flags");
    const gate = test.world.get(test.entity("gate"))!;
    const besideTheGate = { x: 33, y: 0.6, z: 35.8 };
    teleport(test.world, test.player(), besideTheGate);
    test.step(2);
    test.press("interact");
    test.step(2);
    assertEquals(flags.get("gateOpen"), 0, "locked without the key");

    teleport(test.world, test.player(), { x: 36.5, y: 0.6, z: 26.5 }); // onto the key
    assert(await stepUntil(test, () => test.events("itemCollected").length > 0, 30), "picked up");
    assertEquals(test.world.resource("kitItems").count("key"), 1);

    teleport(test.world, test.player(), besideTheGate);
    test.step(2);
    test.press("interact");
    test.step(2);
    assertEquals(flags.get("gateOpen"), 1);
    test.stepSeconds(2);
    assert(gate.transform!.position.y < -0.5, `sunk (y ${gate.transform!.position.y})`);
    assertEquals(gate.interactable!.enabled, false, "an open gate offers no prompt");
  } finally {
    await test.dispose();
  }
});
