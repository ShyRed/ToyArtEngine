/**
 * `createTestWorld` driving the sandbox Project (M16 contract §19.1): the co-op yard Level document
 * loads from the sandbox content folder through the file loader with two Local Players joined, a
 * Stable ID lookup finds the lawn, and Player 2's injected Axis walks Player 2 alone; in the
 * top-down yard (a code Level by name) the Player walks into a gear with an injected Axis, the
 * sandbox counts it and the captured `triggerEntered` events name it.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { setLogLevel, teleport } from "../../mod.ts";
import { sandboxProject } from "../../../../apps/sandbox/toyart.project.ts";
import { sandboxLevels } from "../../../../apps/sandbox/src/levels/levels_by_name.ts";
import { createTestWorld } from "./create_test_world.ts";

setLogLevel("physics", "error");

Deno.test("the co-op yard document loads through the file loader; Player 2 walks alone", async () => {
  const test = await createTestWorld({
    project: sandboxProject,
    level: "level.coop-yard",
    localPlayers: 2,
  });
  try {
    assertEquals(test.world.resource("level").currentId, "level.coop-yard");
    assert(test.world.get(test.entity("lawn"))!.collider !== undefined);
    assertEquals(test.player(0), test.entity("player"));
    test.step(1); // Player 2's Character spawns in the first Tick (M20 §9.2)
    const p1 = test.world.get(test.player(0))!;
    const p2 = test.world.get(test.player(1))!;
    assert(p1.id !== p2.id);
    const p1Start = { ...p1.transform!.position };
    const p2Start = { ...p2.transform!.position };
    test.axis("move", 1, 0, 1);
    test.stepSeconds(0.5);
    assert(p2.transform!.position.x - p2Start.x > 1, "Player 2 walked right");
    assert(Math.abs(p1.transform!.position.x - p1Start.x) < 0.05, "Player 1 stood still");
  } finally {
    await test.dispose();
  }
});

Deno.test("the top-down yard Player collects a gear by walking into it with an injected Axis", async () => {
  const test = await createTestWorld({
    project: sandboxProject,
    levels: sandboxLevels,
    level: "topdownYard",
  });
  try {
    const gear = test.world.findByName("yardGear1")!;
    const player = test.player();
    const at = gear.transform!.position;
    // The yard camera has yaw 0: a move of (1, 0) walks along +X.
    teleport(test.world, player, { x: at.x - 2, y: 0.5, z: at.z });
    test.clearEvents();
    test.axis("move", 1, 0);
    test.stepSeconds(1);
    assertEquals(test.world.resource("sandboxProgress").gears, 1);
    const hits = test.events("triggerEntered").filter((hit) => hit.trigger === gear.id);
    assertEquals(hits.length, 1);
    assertEquals(hits[0].other, player);
  } finally {
    await test.dispose();
  }
});
