/**
 * Checkpoints and respawn (M16 contract §6): reaching checkpoints by order, the Tick-timed respawn
 * sequence after `died` (neutral intent, slot 0's `screenFade`, teleport to the checkpoint +
 * `respawnOffset` or the Level spawn point, health restored, `respawned`), without physics.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { kitPlugins } from "../kit_plugin.ts";
import { applyDamage } from "../combat/apply_damage.ts";
import { capture, enterTrigger, kitGame } from "../combat/kit_test_support.ts";

/** fadeOut 6 Ticks, hold 3, fadeIn 6 at 60 Hz. */
const RESPAWN = { fadeOutS: 0.1, holdS: 0.05, fadeInS: 0.1 };

function respawnGame() {
  return kitGame([
    kitPlugins.combat({ hitStopMs: 0 }),
    kitPlugins.checkpoints({ respawn: RESPAWN }),
  ]);
}

Deno.test("a respawner takes checkpoints of the same or a higher order only", () => {
  const game = respawnGame();
  try {
    const world = game.world;
    const hero = world.spawn({ transform: {}, respawner: {} });
    const first = world.spawn({
      transform: { position: { x: 5, y: 0, z: 0 } },
      checkpoint: { order: 1 },
    });
    const back = world.spawn({ transform: {}, checkpoint: { order: 0 } });
    const next = world.spawn({ transform: {}, checkpoint: { order: 1 } });
    const reached = capture(game, "checkpointReached");
    const bursts = capture(game, "particleBurst");
    enterTrigger(game, first.id, hero.id);
    game.step(1);
    assertEquals(hero.respawner.checkpoint, first.id);
    assertEquals(bursts.poll().map((burst) => [burst.preset, burst.position.x]), [["sparkle", 5]]);
    enterTrigger(game, back.id, hero.id);
    enterTrigger(game, first.id, hero.id);
    game.step(1);
    assertEquals(
      hero.respawner.checkpoint,
      first.id,
      "a lower order and the same one change nothing",
    );
    enterTrigger(game, next.id, hero.id);
    game.step(1);
    assertEquals(hero.respawner.checkpoint, next.id, "the same order counts");
    assertEquals(reached.poll(), [
      { checkpoint: first.id, actor: hero.id },
      { checkpoint: next.id, actor: hero.id },
    ]);
    const crate = world.spawn({ transform: {} });
    enterTrigger(game, next.id, crate.id);
    game.step(1);
    assertEquals(reached.poll().length, 2, "only respawners reach checkpoints");
  } finally {
    game.stop();
  }
});

Deno.test("dying runs fade out, hold, teleport to the checkpoint and fade in, timed in Ticks", () => {
  const game = respawnGame();
  try {
    const world = game.world;
    const checkpoint = world.spawn({
      transform: { position: { x: 10, y: 2, z: 0 } },
      checkpoint: { respawnOffset: { x: 0, y: 0.5, z: 0 } },
    });
    const hero = world.spawn({
      transform: {},
      health: { max: 3, current: 1 },
      respawner: { checkpoint: checkpoint.id },
      characterIntent: {},
      playerInput: { slot: 0 },
    });
    const respawned = capture(game, "respawned");
    const fades: number[] = [];
    applyDamage(world, hero.id, { amount: 1 });
    for (let tick = 0; tick < 18; tick++) {
      game.step(1);
      fades.push(world.resource("screenFade").value);
      assertEquals(hero.characterIntent.move.x, 0, "neutral intent");
      if (tick < 9) assertEquals(hero.transform.position.x, 0, `not moved yet at ${tick}`);
    }
    assertEquals(fades.slice(0, 7).map((v) => Math.round(v * 6)), [0, 1, 2, 3, 4, 5, 6]);
    assertEquals(fades.slice(7, 10), [1, 1, 1]);
    assert(fades[10] < 1 && fades[16] === 0, fades.join(", "));
    assertEquals(hero.transform.position, { x: 10, y: 2.5, z: 0 });
    assertEquals(hero.health.current, 3, "health restored");
    assertEquals(respawned.poll(), [{ entity: hero.id, checkpoint: checkpoint.id }]);
  } finally {
    game.stop();
  }
});

Deno.test("without a checkpoint the respawn goes to the Level spawn point, with no fade off slot 0", () => {
  const game = respawnGame();
  try {
    const world = game.world;
    world.spawn({ transform: { position: { x: -4, y: 1, z: 3 } }, spawnPoint: {} });
    const npc = world.spawn({
      transform: { position: { x: 9, y: 0, z: 0 } },
      health: { max: 2, current: 2 },
      respawner: { restoreHealth: false },
    });
    const respawned = capture(game, "respawned");
    applyDamage(world, npc.id, { amount: 5 });
    for (let tick = 0; tick < 20; tick++) {
      game.step(1);
      assertEquals(world.resource("screenFade").value, 0, "only slot 0's Character fades");
    }
    assertEquals(npc.transform.position, { x: -4, y: 1, z: 3 });
    assertEquals(npc.health.current, 0, "restoreHealth false");
    assertEquals(respawned.poll(), [{ entity: npc.id, checkpoint: null }]);
  } finally {
    game.stop();
  }
});

Deno.test("onDeath false leaves the dead respawner to the Game", () => {
  const game = respawnGame();
  try {
    const hero = game.world.spawn({
      transform: { position: { x: 1, y: 0, z: 0 } },
      health: { max: 1, current: 1 },
      respawner: { onDeath: false },
    });
    const respawned = capture(game, "respawned");
    applyDamage(game.world, hero.id, { amount: 1 });
    game.step(30);
    assertEquals(respawned.poll(), []);
    assertEquals(hero.transform.position.x, 1);
  } finally {
    game.stop();
  }
});
