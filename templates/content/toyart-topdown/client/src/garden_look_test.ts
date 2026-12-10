/**
 * Tests of the garden's look (M22 showcase): the Toy Figures, the desert's Style Zone and the rule
 * that the dressing never moves gameplay. The village, the desert and the figures are visual
 * Entities; the Entities the rules, tests and the server read keep their place and Components.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { teleport } from "@toyart/engine";
import { createTestWorld } from "@toyart/engine/testing";
import { gameProject } from "../toyart.project.ts";
import { DESERT_GRADE, DESERT_LAYER } from "./desert.ts";

const LEVEL = new URL("../content/levels/garden.level.json", import.meta.url);

/** One Level entry as the document stores it. */
type Entry = Record<string, unknown> & { readonly id: string };

async function levelEntries(): Promise<Map<string, Entry>> {
  const level = JSON.parse(await Deno.readTextFile(LEVEL)) as { entities: Entry[] };
  return new Map(level.entities.map((entry) => [entry.id, entry]));
}

/** The grade temperature of the resolved style. */
function gradeTemperature(world: { resource(name: "style"): { preset: unknown } }): number {
  const preset = world.resource("style").preset as { post: { grade: { temperature: number } } };
  return preset.post.grade.temperature;
}

Deno.test("the gameplay Entities keep their place, colliders and gameplay Components", async () => {
  const entries = await levelEntries();
  const position = (id: string) => (entries.get(id)!.transform as { position: unknown }).position;
  assertEquals(position("ground"), { x: 32, y: -0.3, z: 32 });
  assertEquals(entries.get("ground")!.collider, {
    shape: { kind: "box", size: { x: 30, y: 0.5, z: 30 } },
  });
  assertEquals(position("player"), { x: 32, y: 0.6, z: 33 });
  assertEquals(entries.get("player")!.characterController, { movement: { mode: "topDown" } });
  assertEquals(position("spawn"), { x: 32, y: 0.5, z: 33 });
  assertEquals(position("gardener"), { x: 42, y: 0.5, z: 23 });
  assertEquals(position("key"), { x: 36.5, y: 0.4, z: 26.5 });
  assertEquals(position("flower-1"), { x: 23.5, y: 0.3, z: 39.5 });
  assertEquals(position("flower-2"), { x: 28.5, y: 0.3, z: 39.5 });
  assertEquals(position("flower-3"), { x: 24.5, y: 0.3, z: 42.5 });
  assertEquals(position("gate"), { x: 33, y: 0.75, z: 37 });
  assertEquals(entries.get("gate")!.collider, {
    shape: { kind: "box", size: { x: 2, y: 1.5, z: 0.4 } },
  });
  const gameplayComponents: Record<string, readonly string[]> = {
    gardener: ["dialogueSpeaker", "interactable", "networked", "npcBrain", "pathFollower"],
    gate: ["gardenGate", "interactable", "rigidBody", "signalMover"],
    player: ["characterController", "playerInput"],
    spawn: ["spawnPoint"],
  };
  for (const [id, components] of Object.entries(gameplayComponents)) {
    for (const component of components) {
      assert(component in entries.get(id)!, `${id} keeps ${component}`);
    }
  }
  // Only visual Entities were added: none of them has a collider.
  const gameplay = new Set(["ground", "gate"]);
  for (const [id, entry] of entries) {
    if (!gameplay.has(id)) assertEquals("collider" in entry, false, `${id} has no collider`);
  }
});

Deno.test("the Player is a Toy Figure humanoid on the same Character Controller", async () => {
  const test = await createTestWorld({ project: gameProject });
  try {
    const player = test.world.get(test.player())!;
    assertEquals(player.toyFigure?.archetype, "humanoid");
    assertEquals(player.toyFigure?.spec?.archetype, "humanoid");
    assertEquals(player.mesh, undefined, "no capsule mesh any more");
    assertEquals(player.characterController?.movement.mode, "topDown");
    assert(player.styleAnchor !== undefined, "the Player drives the Style Zones");
  } finally {
    await test.dispose();
  }
});

Deno.test("the gardener's Toy Figure is a child standing on the ground under him", async () => {
  const test = await createTestWorld({ project: gameProject });
  try {
    const gardener = test.world.get(test.entity("gardener"))!;
    const figure = test.world.get(test.entity("gardener-figure"))!;
    assertEquals(figure.toyFigure?.archetype, "humanoid");
    assertEquals(figure.parent?.entity, gardener.id);
    test.stepSeconds(2); // he walks toward the west bed (offline: in a straight line)
    const at = gardener.transform!.position;
    const feet = figure.transform!.position;
    assertAlmostEquals(feet.x, at.x, 1e-6);
    assertAlmostEquals(feet.z, at.z, 1e-6);
    assertAlmostEquals(feet.y, at.y - 0.5, 1e-6);
  } finally {
    await test.dispose();
  }
});

Deno.test("the desert behind the gate takes the desert grade; the village keeps its own", async () => {
  const test = await createTestWorld({ project: gameProject });
  try {
    const style = test.world.resource("style");
    assertEquals(style.registry.layer(DESERT_LAYER), DESERT_GRADE);
    const village = gradeTemperature(test.world);
    assert(village < DESERT_GRADE.post!.grade!.temperature!, `village ${village}`);

    teleport(test.world, test.player(), { x: 26, y: 0.6, z: 42 }); // in the flower room
    test.step(3);
    assertAlmostEquals(gradeTemperature(test.world), 0.19, 1e-6);
    assert(style.layers().some((layer) => layer.kind === "zone" && layer.weight === 1));

    teleport(test.world, test.player(), { x: 32, y: 0.6, z: 33 }); // back at the start
    test.step(3);
    assertAlmostEquals(gradeTemperature(test.world), village, 1e-6);
  } finally {
    await test.dispose();
  }
});
