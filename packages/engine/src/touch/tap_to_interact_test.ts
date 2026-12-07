/**
 * Tap-to-interact (M18 contract §12.6): `emitTouchTapped` picks and emits `touchTapped`, and the
 * Gameplay Kit's Interactables treat a tap on an Interactable (or a child of one) in range of slot
 * 0's Player Character as `interact` on it, whatever is focused; out of range, disabled or on
 * nothing, a tap does nothing.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Entity } from "@toyart/core";
import type { PickHit } from "@toyart/render";
import { capture, kitGame } from "../kit/combat/kit_test_support.ts";
import { kitPlugins } from "../kit/kit_plugin.ts";
import { emitTouchTapped } from "./tap_to_interact.ts";

/** A renderer whose pick returns `entity` (null: nothing hit). */
function pickingRenderer(entity: () => Entity | null) {
  return {
    pick(): PickHit | null {
      const hit = entity();
      return hit === null ? null : {
        entity: hit,
        point: { x: 1, y: 2, z: 3 },
        normal: { x: 0, y: 1, z: 0 },
        distance: 4,
      };
    },
  };
}

Deno.test("emitTouchTapped emits the picked Entity and point, or entity null", () => {
  const game = kitGame([]);
  try {
    const box = game.world.spawn({ transform: {} });
    const taps = capture(game, "touchTapped");
    emitTouchTapped(game.events, pickingRenderer(() => box), 10, 20);
    emitTouchTapped(game.events, pickingRenderer(() => null), 30, 40);
    emitTouchTapped(game.events, null, 50, 60);
    assertEquals(taps.poll(), [
      { x: 10, y: 20, entity: box.id, point: { x: 1, y: 2, z: 3 } },
      { x: 30, y: 40, entity: null },
      { x: 50, y: 60, entity: null },
    ]);
  } finally {
    game.stop();
  }
});

Deno.test("a tap on an Interactable in range interacts with it, not the focused one", () => {
  const game = kitGame([kitPlugins.interaction()]);
  try {
    const world = game.world;
    const hero = world.spawn({ transform: {}, playerInput: { slot: 0 } });
    const near = world.spawn({ transform: { position: { x: 0.5, y: 0, z: 0 } }, interactable: {} });
    const chest = world.spawn({
      transform: { position: { x: 1.2, y: 0, z: 0 } },
      interactable: { once: true },
    });
    // The picked mesh is a child of the chest.
    const lid = world.spawn({ transform: {}, parent: { entity: chest.id } });
    const used = capture(game, "interacted");
    game.step(1);
    assertEquals(world.resource("interactionFocus").focus(0), near.id);
    emitTouchTapped(game.events, pickingRenderer(() => lid), 100, 100);
    game.step(1);
    assertEquals(used.poll(), [{ entity: chest.id, actor: hero.id, slot: 0 }]);
    assertEquals(chest.interactable.enabled, false, "once");
    emitTouchTapped(game.events, pickingRenderer(() => chest), 100, 100);
    game.step(1);
    assertEquals(used.poll().length, 1, "disabled now");
  } finally {
    game.stop();
  }
});

Deno.test("a tap out of range, on nothing or on a non-Interactable does nothing", () => {
  const game = kitGame([kitPlugins.interaction()]);
  try {
    const world = game.world;
    world.spawn({ transform: {}, playerInput: { slot: 0 } });
    const far = world.spawn({ transform: { position: { x: 5, y: 0, z: 0 } }, interactable: {} });
    const rock = world.spawn({ transform: { position: { x: 0.5, y: 0, z: 0 } } });
    const used = capture(game, "interacted");
    game.step(1);
    emitTouchTapped(game.events, pickingRenderer(() => far), 1, 1);
    emitTouchTapped(game.events, pickingRenderer(() => null), 1, 1);
    emitTouchTapped(game.events, pickingRenderer(() => rock), 1, 1);
    game.step(1);
    assertEquals(used.poll(), []);
    assertEquals(far.interactable.enabled, true);
  } finally {
    game.stop();
  }
});
