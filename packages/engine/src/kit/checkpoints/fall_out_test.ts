/**
 * Falling out with real physics (M16 contract §6): a respawner with `onFallOut` below the Level's
 * `killPlaneY` is held above the plane while the screen fades, then respawns at its checkpoint;
 * the M04 kill plane (`levelFellOut`, the teleport to the spawn point) never fires for it.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, setLogLevel } from "../../../mod.ts";
import { memoryContent } from "../../testing/memory_content.ts";
import { kitPlugins } from "../kit_plugin.ts";
import { capture } from "../combat/kit_test_support.ts";

const fallLevel = {
  type: "level",
  formatVersion: 4,
  id: "level.kitfall",
  name: "kitfall",
  settings: { perspective: "full3d", killPlaneY: -5 },
  componentVersions: {
    atSpawnPoint: 1,
    checkpoint: 1,
    collider: 1,
    respawner: 1,
    rigidBody: 1,
    spawnPoint: 1,
    transform: 1,
  },
  entities: [
    {
      id: "ground",
      transform: { position: { x: 0, y: -0.5, z: 0 } },
      collider: { shape: { kind: "box", size: { x: 12, y: 1, z: 6 } } },
    },
    { id: "spawn", transform: { position: { x: 0, y: 1, z: 0 } }, spawnPoint: {} },
    { id: "flag", transform: { position: { x: 4, y: 0.5, z: 0 } }, checkpoint: {} },
    {
      id: "hero",
      transform: { position: { x: 0, y: 0, z: 0 } },
      collider: { shape: { kind: "box", size: { x: 0.5, y: 0.5, z: 0.5 } } },
      rigidBody: {},
      atSpawnPoint: {},
      respawner: {},
    },
  ],
};

Deno.test("a fallen respawner respawns at its checkpoint instead of the kill-plane teleport", async () => {
  setLogLevel("physics", "error");
  const content = await memoryContent([fallLevel]);
  const game = createGame({
    headless: true,
    assets: content.assets,
    level: "level.kitfall",
    plugins: [kitPlugins.checkpoints({ respawn: { fadeOutS: 0.1, holdS: 0.1, fadeInS: 0.1 } })],
  });
  await game.start();
  try {
    const world = game.world;
    const ids = world.resource("stableIds");
    const hero = world.get(ids.get("hero")!)!;
    const flag = ids.get("flag")!;
    hero.respawner!.checkpoint = flag;
    const fellOut = capture(game, "levelFellOut");
    const respawned = capture(game, "respawned");
    hero.transform!.position.x = 20; // over the void
    game.physics.syncNow();
    let lowest = Infinity;
    for (let tick = 0; tick < 300 && respawned.poll().length === 0; tick++) {
      game.step(1);
      lowest = Math.min(lowest, hero.transform!.position.y);
    }
    assertEquals(respawned.events, [{ entity: hero.id, checkpoint: flag }]);
    assertEquals(fellOut.poll(), [], "the M04 kill plane never saw it");
    assert(lowest > -5.5, `held near the plane (${lowest})`);
    game.step(90);
    const position = hero.transform!.position;
    assert(Math.abs(position.x - 4) < 0.01, `at the checkpoint (${position.x})`);
    assert(position.y > -0.01 && position.y < 1.1, `resting on the ground (${position.y})`);
    assertEquals(fellOut.poll(), []);
  } finally {
    game.stop();
  }
});
