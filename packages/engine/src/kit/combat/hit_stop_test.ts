/**
 * Hit-stop (M16 contract §8): offline a hit holds Ticks (`kit.hitStop`, one hold at a time) until
 * `hitStopMs` of real time passed; online it squashes the target and adds camera trauma instead;
 * `hitStopMs` 0 turns both off.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { definePlugin, defineSystem, type EntityId } from "@toyart/core";
import { kitPlugins } from "../kit_plugin.ts";
import { applyDamage, type DamageOutcome } from "./apply_damage.ts";
import { HIT_STOP_HOLD } from "./hit_stop.ts";
import { goOnline, kitGame } from "./kit_test_support.ts";

Deno.test("offline a hit holds Ticks until hitStopMs of real time passed", () => {
  const game = kitGame([kitPlugins.combat({ hitStopMs: 60 })]);
  try {
    const a = game.world.spawn({ transform: {}, health: {} });
    const b = game.world.spawn({ transform: {}, health: {} });
    applyDamage(game.world, a.id, { amount: 1 });
    applyDamage(game.world, b.id, { amount: 1 });
    assertEquals(game.time.holds, [HIT_STOP_HOLD], "at most one hold at a time");
    game.advance(0.04);
    assertEquals(game.time.holds, [HIT_STOP_HOLD], "40 ms of 60");
    game.advance(0.03);
    assertEquals(game.time.holds, [], "released after 60 ms");
  } finally {
    game.stop();
  }
});

Deno.test("hitStopMs 0 turns the hit-stop off", () => {
  const game = kitGame([kitPlugins.combat({ hitStopMs: 0 })]);
  try {
    const target = game.world.spawn({ transform: {}, health: {} });
    applyDamage(game.world, target.id, { amount: 1 });
    assertEquals(game.time.holds, []);
  } finally {
    game.stop();
  }
});

Deno.test("online a hit squashes the target and shakes the camera instead of holding", () => {
  // squash() needs a Tick, so the hit comes from a test System, as a kit System's would.
  const pending: { target: EntityId | null; outcome: DamageOutcome | null } = {
    target: null,
    outcome: null,
  };
  const hitter = definePlugin({
    name: "hitter",
    doc: "Applies one queued hit inside a Tick.",
    systems: {
      hit: defineSystem({
        phase: "tick",
        run(world) {
          if (pending.target === null) return;
          pending.outcome = applyDamage(world, pending.target, { amount: 1 });
          pending.target = null;
        },
      }),
    },
  });
  const game = kitGame([kitPlugins.combat(), hitter]);
  try {
    goOnline(game);
    const camera = game.world.spawn({ transform: {}, camera: { active: true } });
    const target = game.world.spawn({
      transform: {},
      health: {},
      networked: {},
      netEntity: { netId: 4, owner: 1 },
    });
    pending.target = target.id;
    game.step(1);
    assertEquals(pending.outcome, "applied");
    assertEquals(game.time.holds, [], "a Room cannot pause for one client");
    assertEquals(target.squash?.kind, "impact");
    assert(Math.abs(camera.camera.trauma - 0.2) < 0.02, String(camera.camera.trauma));
  } finally {
    game.stop();
  }
});
