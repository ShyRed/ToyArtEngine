/**
 * Platformer enemy helpers (M16 contract §12): patrol between two points with turns at the points
 * and a chase on the same lane, the stomp (bounce, damage, `stomped`, no contact damage in the same
 * Tick), contact damage with a knockback away from the enemy, and the online stomp of a Remote
 * Copy (sent to its Owner as the `Damage` Entity message). Headless: positions are set by hand.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { Vec3 } from "@toyart/core";
import type { HeadlessGame } from "../../../mod.ts";
import { kitPlugins } from "../kit_plugin.ts";
import { capture, goOnline, kitGame } from "../combat/kit_test_support.ts";
import { PRUNE_EVERY_TICKS } from "../prune_despawned.ts";
import { enemiesRuntimeOf } from "./enemies_state.ts";

function enemiesGame(): HeadlessGame {
  return kitGame([kitPlugins.combat({ hitStopMs: 0 }), kitPlugins.enemies()]);
}

function spawnPatroller(game: HeadlessGame, patrol: Record<string, unknown> = {}) {
  return game.world.spawn({
    transform: {},
    characterController: { movement: { mode: "platformer" } },
    characterState: {},
    characterIntent: {},
    patrol,
  });
}

function spawnHero(game: HeadlessGame, position: Vec3, velocityY = 0) {
  return game.world.spawn({
    transform: { position },
    playerInput: { slot: 0 },
    characterController: { height: 1, radius: 0.3, movement: { mode: "platformer" } },
    characterState: { velocity: { x: 0, y: velocityY, z: 0 } },
    characterIntent: {},
    health: { max: 3, current: 3 },
  });
}

Deno.test("a patroller walks to pointB, turns there and walks back", () => {
  const game = enemiesGame();
  try {
    const enemy = spawnPatroller(game, { speed: 0.5 });
    game.step(1);
    assertEquals(enemy.characterIntent.move.x, 0.5);
    enemy.transform.position.x = 2; // reached home + pointB
    game.step(1);
    assertEquals(enemy.patrol.direction, -1);
    assertEquals(enemy.characterIntent.move.x, -0.5);
    enemy.transform.position.x = -2; // reached home + pointA
    game.step(1);
    assertEquals(enemy.patrol.direction, 1);
    assertEquals(enemy.characterIntent.move.x, 0.5);
  } finally {
    game.stop();
  }
});

Deno.test("a patroller chases a Player Character in range on its lane only", () => {
  const game = enemiesGame();
  try {
    const enemy = spawnPatroller(game, { chaseRangeM: 3, chaseSpeed: 0.8 });
    const hero = spawnHero(game, { x: -1.5, y: 0, z: 0 });
    game.step(1);
    assertEquals(enemy.characterIntent.move.x, -0.8, "chases toward -X");
    hero.transform.position.z = 2; // another lane
    game.step(1);
    assertEquals(enemy.characterIntent.move.x, 0.5, "back to patrolling toward pointB");
  } finally {
    game.stop();
  }
});

Deno.test("patrol homes of despawned patrollers are pruned", () => {
  const game = enemiesGame();
  try {
    const enemy = spawnPatroller(game);
    game.step(1);
    const homes = enemiesRuntimeOf(game.world).homes;
    assert(homes.has(enemy.id));
    game.world.despawn(enemy);
    game.step(PRUNE_EVERY_TICKS + 1);
    assertEquals(homes.has(enemy.id), false);
  } finally {
    game.stop();
  }
});

Deno.test("online, a patroller chases a stripped Remote Copy of another Player's Character", () => {
  const game = enemiesGame();
  try {
    goOnline(game, 1);
    const enemy = spawnPatroller(game, { chaseRangeM: 3, chaseSpeed: 0.8 });
    game.world.spawn({
      transform: { position: { x: -1.5, y: 0, z: 0 } },
      characterState: {},
      collider: { shape: { kind: "capsule" }, layer: "player" },
      networked: {},
      netEntity: { netId: 9, owner: 2 },
      netRemote: {},
    });
    game.step(1);
    assertEquals(enemy.characterIntent.move.x, -0.8, "chases toward -X");
  } finally {
    game.stop();
  }
});

Deno.test("landing on a stompable enemy bounces, damages it and spares the stomper", () => {
  const game = enemiesGame();
  try {
    const enemy = game.world.spawn({
      transform: {},
      stompable: { bounceSpeed: 9, damage: 99 },
      contactDamage: { amount: 1 },
      health: { max: 1, current: 1, defeatDelayS: 1 },
    });
    // Enemy box top at 0.5 (no collider: half extent 0.5); hero feet at 0.52, falling.
    const hero = spawnHero(game, { x: 0.2, y: 1.02, z: 0 }, -3);
    const stomped = capture(game, "stomped");
    const damaged = capture(game, "damaged");
    game.step(1);
    assertEquals(stomped.poll(), [{ enemy: enemy.id, actor: hero.id }]);
    assertAlmostEquals(hero.characterState.velocity.y, 9, 1e-9);
    assertEquals(enemy.health.current, 0);
    assertEquals(hero.health.current, 3, "no contact damage in the stomp Tick");
    assertEquals(damaged.poll().map((event) => [event.target, event.kind]), [[enemy.id, "stomp"]]);
  } finally {
    game.stop();
  }
});

Deno.test("touching a contactDamage enemy from the side hurts and knocks away", () => {
  const game = enemiesGame();
  try {
    game.world.spawn({
      transform: {},
      stompable: {},
      contactDamage: { amount: 1, knockbackSpeed: 6 },
    });
    const hero = spawnHero(game, { x: 0.8, y: 0, z: 0 });
    const stomped = capture(game, "stomped");
    const damaged = capture(game, "damaged");
    game.step(1);
    assertEquals(stomped.poll(), [], "not from above");
    assertEquals(damaged.poll().map((event) => [event.target, event.kind]), [[hero.id, "contact"]]);
    assertEquals(hero.health.current, 2);
    assert(hero.characterState.velocity.x > 0, "pushed toward +X, away from the enemy");
    assert(hero.characterState.velocity.y > 0, "with a lift");
    game.step(1);
    assertEquals(hero.health.current, 2, "invulnerable right after the hit");
  } finally {
    game.stop();
  }
});

Deno.test("online, stomping a Remote Copy sends Damage to its Owner", () => {
  const game = enemiesGame();
  try {
    const room = goOnline(game, 1);
    const enemy = game.world.spawn({
      transform: {},
      stompable: { damage: 2 },
      health: { max: 2, current: 2 },
      networked: {},
      netEntity: { netId: 7, owner: 2 },
      netRemote: {},
    });
    const hero = spawnHero(game, { x: 0, y: 1.02, z: 0 }, -3);
    const stomped = capture(game, "stomped");
    game.step(1);
    assertEquals(stomped.poll(), [{ enemy: enemy.id, actor: hero.id }]);
    assertEquals(enemy.health.current, 2, "the Owner applies it");
    assertEquals(room.sent.map((sent) => [sent.entity, sent.message]), [[enemy.id, "Damage"]]);
  } finally {
    game.stop();
  }
});

Deno.test("online, contact damage reaches a stripped Remote Copy of another Player's Character", () => {
  const game = enemiesGame();
  try {
    const room = goOnline(game, 1);
    game.world.spawn({ transform: {}, contactDamage: { amount: 1, knockbackSpeed: 6 } });
    // A default Remote Copy: no playerInput or characterController, a capsule collider instead.
    const other = game.world.spawn({
      transform: { position: { x: 0.8, y: 0, z: 0 } },
      characterState: {},
      collider: { shape: { kind: "capsule", height: 1, radius: 0.3 }, layer: "player" },
      health: { max: 3, current: 3 },
      networked: {},
      netEntity: { netId: 9, owner: 2 },
      netRemote: {},
    });
    game.step(1);
    assertEquals(other.health.current, 3, "the Owner applies it");
    assertEquals(room.sent.map((sent) => [sent.entity, sent.message]), [[other.id, "Damage"]]);
  } finally {
    game.stop();
  }
});
