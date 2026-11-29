/**
 * The camera-physics seam (M02 contract §10.1, §15.2): unbound and not-ready answers, bound in the
 * engine Plugin's setup and unbound by its disposer, sphere casts on the camera-blocking layers only,
 * and the character reads.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation, type EntityId, type Simulation, type World } from "@toyart/core";
import { createRenderPlugin } from "@toyart/render";
import {
  createEnginePlugin,
  createEngineWiring,
  createWorldPluginFor,
  type EngineWiring,
} from "../engine_plugin.ts";
import type { GameOptionsBase } from "../game_options.ts";
import { collectPlugins } from "../resolve_options.ts";
import { GROUND, topDownCharacter } from "../testing/test_levels.ts";
import { createCameraPhysicsSeam } from "./camera_physics_seam.ts";

const ORIGIN = { x: 0, y: 1, z: 0 };
const ALONG_X = { x: 1, y: 0, z: 0 };

/** The Plugins createGame would collect for a headless Game, around `wiring`. */
function engineSimulation(
  options: GameOptionsBase,
): { simulation: Simulation; wiring: EngineWiring } {
  const wiring = createEngineWiring(options);
  const plugins = collectPlugins(
    options,
    createRenderPlugin({ mode: "headless", cameraPhysics: wiring.cameraPhysics }),
    createWorldPluginFor(wiring, options),
    createEnginePlugin(wiring),
    "none",
  );
  const simulation = createSimulation({ plugins, onSystemError: "throw" });
  wiring.tickBoundary.attach(simulation);
  return { simulation, wiring };
}

/** A wall at x = 5 on `layer`, a character at the origin; returns the character's id. */
function spawnScene(world: World, layer: "world" | "prop"): EntityId {
  world.spawn(GROUND);
  world.spawn({
    transform: { position: { x: 5, y: 1, z: 0 } },
    collider: { shape: { kind: "box", size: { x: 1, y: 2, z: 4 } }, layer },
  });
  return world.spawn(topDownCharacter("player", 0, 0)).id;
}

Deno.test("an unbound seam answers null and undefined", () => {
  const seam = createCameraPhysicsSeam();
  assertEquals(seam.castSphere(ORIGIN, ALONG_X, 10, 0.2, null), null);
  assertEquals(seam.grounded(1 as EntityId), undefined);
  assertEquals(seam.groundY(1 as EntityId), undefined);
});

Deno.test("bound in setup but not ready before load; ready after; unbound by the disposer", async () => {
  const { simulation, wiring } = engineSimulation({});
  const seam = wiring.cameraPhysics;
  try {
    const player = spawnScene(simulation.world, "world");
    assertEquals(seam.castSphere(ORIGIN, ALONG_X, 10, 0.2, null), null, "not ready before load");
    assertEquals(seam.grounded(player), undefined);

    await simulation.load();
    simulation.world.resource("physics").settle();
    simulation.step(2);
    assertAlmostEquals(seam.castSphere(ORIGIN, ALONG_X, 10, 0.2, player)!, 4.3, 1e-3);
    assertEquals(seam.grounded(player), true);
    assertAlmostEquals(seam.groundY(player)!, 0, 1e-2);
    assertEquals(seam.grounded(simulation.world.entities[0].id), undefined, "not a character");
  } finally {
    simulation.dispose();
  }
  assertEquals(seam.castSphere(ORIGIN, ALONG_X, 10, 0.2, null), null, "unbound after dispose");
});

Deno.test("castSphere hits only PhysicsOptions.cameraBlockingLayers and ignores `ignore`", async () => {
  for (const cameraBlockingLayers of [undefined, ["world", "prop", "player"] as const]) {
    const { simulation, wiring } = engineSimulation({ physics: { cameraBlockingLayers } });
    try {
      const player = spawnScene(simulation.world, "prop");
      await simulation.load();
      simulation.world.resource("physics").settle();
      const distance = wiring.cameraPhysics.castSphere(ORIGIN, ALONG_X, 10, 0.2, player);
      if (cameraBlockingLayers === undefined) {
        assertEquals(distance, null, "props never push the camera by default");
      } else {
        assertAlmostEquals(distance!, 4.3, 1e-3);
      }
      if (cameraBlockingLayers !== undefined) {
        // From inside the character's capsule: a hit at distance 0, unless it is `ignore`d.
        const inside = { x: 0, y: 0.5, z: 0 };
        assertEquals(wiring.cameraPhysics.castSphere(inside, ALONG_X, 1, 0.05, null), 0);
        assertEquals(wiring.cameraPhysics.castSphere(inside, ALONG_X, 1, 0.05, player), null);
      }
    } finally {
      simulation.dispose();
    }
  }
});

Deno.test("groundBelow casts straight down on the blocking layers and ignores `ignore` (M03 §7.4)", async () => {
  const unbound = createCameraPhysicsSeam();
  assertEquals(unbound.groundBelow({ x: 0, y: 3, z: 0 }, 50, null), null, "unbound");
  const { simulation, wiring } = engineSimulation({});
  const seam = wiring.cameraPhysics;
  try {
    const player = spawnScene(simulation.world, "world");
    assertEquals(seam.groundBelow({ x: 0, y: 3, z: 0 }, 50, null), null, "not ready before load");
    await simulation.load();
    simulation.world.resource("physics").settle();
    // The wall at x = 5 is 2 m tall on the world layer: its top is at y = 2.
    assertAlmostEquals(seam.groundBelow({ x: 5, y: 6, z: 0 }, 50, null)!, 2, 1e-3);
    // Above the character: its capsule is on the player layer, so the ground (top at y = 0) answers.
    assertAlmostEquals(seam.groundBelow({ x: 0, y: 4, z: 0 }, 50, player)!, 0, 1e-3);
    assertEquals(seam.groundBelow({ x: 0, y: 4, z: 0 }, 1, null), null, "beyond maxDistance");
  } finally {
    simulation.dispose();
  }
});
