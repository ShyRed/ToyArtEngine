/**
 * Example "npc-steering" headless: the hen wanders off her home, the puppy follows a near Player
 * Character and sits by it, and the mouse flees and comes back home after 2 s.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { teleport, type Vec3 } from "@toyart/engine";
import { named, simulateUntil, startExample } from "../example_test_world.ts";
import { NPC_HOMES, npcSteeringExample } from "./npc_steering.ts";

/** Horizontal distance. */
function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

Deno.test("npc-steering: the hen wanders and the puppy follows a near Player", async () => {
  const test = await startExample(npcSteeringExample);
  try {
    const hen = named(test, "hen");
    const puppy = named(test, "puppy");
    test.stepSeconds(2);
    assert(distance(hen.transform!.position, NPC_HOMES.hen) > 0.2, "the hen moved");
    assertEquals(puppy.npcBrain!.state, "sit", "the Player is far away");

    teleport(test.world, test.player(), { x: 0, y: 0.5, z: 0 });
    assert(simulateUntil(test, () => puppy.npcBrain!.state === "follow", 10));
    assert(simulateUntil(test, () => puppy.npcBrain!.state === "sit", 300), "sat down by it");
    const player = test.world.get(test.player())!.transform!.position;
    assert(distance(puppy.transform!.position, player) < 1.3);
    const changes = test.events("npcStateChanged").filter((event) => event.entity === puppy.id);
    assertEquals(changes.map((event) => event.to), ["follow", "sit"]);
  } finally {
    await test.dispose();
  }
});

Deno.test("npc-steering: the mouse flees and returns home after 2 s", async () => {
  const test = await startExample(npcSteeringExample);
  try {
    const mouse = named(test, "mouse");
    teleport(test.world, test.player(), { x: 3, y: 0.5, z: -3 });
    assert(simulateUntil(test, () => mouse.npcBrain!.state === "run", 10));
    test.stepSeconds(1);
    assert(distance(mouse.transform!.position, NPC_HOMES.mouse) > 1, "it ran away");
    teleport(test.world, test.player(), { x: -8, y: 0.5, z: 6 });
    assert(simulateUntil(test, () => mouse.npcBrain!.state === "home", 120));
    test.stepSeconds(4);
    assert(distance(mouse.transform!.position, NPC_HOMES.mouse) < 0.5, "back home");
  } finally {
    await test.dispose();
  }
});
