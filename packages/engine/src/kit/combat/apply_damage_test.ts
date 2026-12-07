/**
 * Health and damage (M16 contract §8): `applyDamage` offline (invulnerability window, floor 0,
 * `damaged`, `died`, the defeat despawn after `defeatDelayS` with a `hitStars` burst, TAE9035
 * without health) and online (a Remote Copy gets the `Damage` Entity message; the Owner applies a
 * received message at the next Tick).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, type EntityId } from "@toyart/core";
import { kitPlugins } from "../kit_plugin.ts";
import { applyDamage } from "./apply_damage.ts";
import { capture, goOnline, kitGame } from "./kit_test_support.ts";

function combatGame() {
  return kitGame([kitPlugins.combat({ hitStopMs: 0 })]);
}

Deno.test("applyDamage lowers health, then ignores hits inside the invulnerability window", () => {
  const game = combatGame();
  try {
    const target = game.world.spawn({ transform: {}, health: { max: 3, current: 3 } });
    const damaged = capture(game, "damaged");
    game.step(1);
    assertEquals(applyDamage(game.world, target.id, { amount: 1, kind: "contact" }), "applied");
    assertEquals(target.health.current, 2);
    assertEquals(applyDamage(game.world, target.id, { amount: 1 }), "ignored", "invulnerable");
    assertEquals(
      applyDamage(game.world, target.id, { amount: 1, ignoreInvulnerable: true }),
      "applied",
    );
    assertEquals(target.health.current, 1);
    assertEquals(damaged.poll().map((event) => [event.amount, event.remaining, event.kind]), [
      [1, 2, "contact"],
      [1, 1, "hit"],
    ]);
    game.step(60); // past invulnerableS 0.8 s
    assertEquals(
      applyDamage(game.world, target.id, { amount: 0 }),
      "ignored",
      "amount must be > 0",
    );
    assertEquals(applyDamage(game.world, target.id, { amount: 1 }), "applied");
  } finally {
    game.stop();
  }
});

Deno.test("health reaching 0 emits died and despawns a non-respawner after defeatDelayS", () => {
  const game = combatGame();
  try {
    const source = game.world.spawn({ transform: {} });
    const target = game.world.spawn({
      transform: { position: { x: 2, y: 0, z: 0 } },
      health: { max: 2, current: 2, defeatDelayS: 0.1 },
    });
    const died = capture(game, "died");
    const bursts = capture(game, "particleBurst");
    applyDamage(game.world, target.id, { amount: 5, source: source.id, kind: "stomp" });
    assertEquals(target.health.current, 0, "floor 0");
    assertEquals(died.poll(), [{ entity: target.id, source: source.id, kind: "stomp" }]);
    assertEquals(applyDamage(game.world, target.id, { amount: 1 }), "ignored", "already at 0");
    game.step(3);
    assert(game.world.get(target.id) !== undefined, "still there before defeatDelayS");
    game.step(5);
    assertEquals(game.world.get(target.id), undefined, "despawned");
    assertEquals(bursts.poll().map((burst) => burst.preset), ["hitStars"]);
  } finally {
    game.stop();
  }
});

Deno.test("a respawner is not despawned when it dies", () => {
  const game = kitGame([kitPlugins.combat({ hitStopMs: 0 }), kitPlugins.checkpoints()]);
  try {
    const target = game.world.spawn({
      transform: {},
      health: { max: 1, current: 1, defeatDelayS: 0 },
      respawner: {},
    });
    applyDamage(game.world, target.id, { amount: 1 });
    game.step(5);
    assert(game.world.get(target.id) !== undefined);
  } finally {
    game.stop();
  }
});

Deno.test("damage to an Entity without health is ignored with one TAE9035 warning", () => {
  const game = combatGame();
  const logs = captureLogs();
  try {
    const target = game.world.spawn({ transform: {} });
    assertEquals(applyDamage(game.world, target.id, { amount: 1 }), "ignored");
    assertEquals(applyDamage(game.world, target.id, { amount: 1 }), "ignored");
    const warnings = logs.records.filter((record) => record.message.includes("TAE9035"));
    assertEquals(warnings.length, 1);
    assertEquals(
      applyDamage(game.world, 9999 as EntityId, { amount: 1 }),
      "ignored",
      "no such Entity",
    );
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("online, damage to a Remote Copy is sent to its Owner as the Damage message", () => {
  const game = combatGame();
  try {
    const room = goOnline(game);
    const source = game.world.spawn({ transform: {}, uid: { value: "hero" }, playerInput: {} });
    const remote = game.world.spawn({
      transform: {},
      health: {},
      networked: {},
      netEntity: { netId: 7, owner: 2 },
      netRemote: {},
    });
    const outcome = applyDamage(game.world, remote.id, {
      amount: 1,
      kind: "contact",
      source: source.id,
      knockback: { x: 3, y: 1, z: 0 },
    });
    assertEquals(outcome, "sent");
    assertEquals(remote.health.current, 3, "the Owner applies it, not this client");
    assertEquals(room.sent, [{
      entity: remote.id,
      message: "Damage",
      payload: { amount: 1, kind: "contact", kx: 3, ky: 1, kz: 0, stunS: 0.25, source: "hero" },
      player: 0,
    }]);
    const unbound = game.world.spawn({ transform: {}, health: {}, networked: {} });
    assertEquals(applyDamage(game.world, unbound.id, { amount: 1 }), "ignored", "not ours");
  } finally {
    game.stop();
  }
});

Deno.test("the Owner applies a received Damage message at the next Tick", () => {
  const game = combatGame();
  try {
    const room = goOnline(game);
    game.world.spawn({ transform: {}, uid: { value: "spiky" } });
    const owned = game.world.spawn({
      transform: {},
      health: { max: 3, current: 3 },
      networked: {},
      netEntity: { netId: 3, owner: 1 },
    });
    const damaged = capture(game, "damaged");
    game.step(1); // subscribes to Damage
    room.deliver("Damage", owned.id, {
      amount: 2,
      kind: "contact",
      kx: 0,
      ky: 0,
      kz: 0,
      stunS: 0.25,
      source: "spiky",
    });
    assertEquals(owned.health.current, 3, "not applied in Frame code");
    game.step(1);
    assertEquals(owned.health.current, 1);
    const spiky = game.world.resource("stableIds").get("spiky")!;
    assertEquals(damaged.poll().map((event) => [event.source, event.kind]), [[spiky, "contact"]]);
  } finally {
    game.stop();
  }
});

Deno.test("the Owner drops or clamps a received Damage message it cannot trust", () => {
  const game = combatGame();
  try {
    const room = goOnline(game);
    const owned = game.world.spawn({
      transform: {},
      health: { max: 3, current: 3, invulnerableS: 0 },
      networked: {},
      netEntity: { netId: 3, owner: 1 },
    });
    const died = capture(game, "died");
    const hit = { kind: "contact", kx: 0, ky: 0, kz: 0, stunS: 0, source: "" };
    game.step(1); // subscribes to Damage
    for (const amount of [-5, NaN, Infinity, 0]) {
      room.deliver("Damage", owned.id, { ...hit, amount });
      game.step(1);
      assertEquals(owned.health.current, 3, `amount ${amount} is dropped`);
    }
    assertEquals(died.poll(), [], "no defeat from a NaN amount");
    room.deliver("Damage", owned.id, { ...hit, amount: 1, kx: NaN, ky: 1e9, stunS: Infinity });
    game.step(1);
    assertEquals(owned.health.current, 2, "a finite amount still lands");
  } finally {
    game.stop();
  }
});
