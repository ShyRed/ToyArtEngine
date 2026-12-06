/**
 * Device loss and restore (M20 §4.3, exit criterion 2): an unplugged pad marks its Player
 * `deviceLost` with neutral input in the same poll, joins wait while a Player is lost, a button on
 * an unowned pad restores the Player (also on another index) with the press suppressed, and slot 0
 * is lost only while pinned to a pad.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Vec2 } from "@toyart/core";
import { createLocalPlayersHarness, SOUTH } from "../testing/local_players_harness.ts";

/** Slot 0 on pad 0, Player 2 on pad 1. */
function twoPlayers() {
  const t = createLocalPlayersHarness({ max: 3 });
  t.tapPad(0);
  t.tapPad(1);
  t.step(1);
  assertEquals(t.local.count, 2);
  t.events.joined.read();
  return t;
}

Deno.test("an unplugged pad marks its Player deviceLost; its Input goes neutral at once", () => {
  const t = twoPlayers();
  const p2 = t.local.input(1)!;
  t.button(1, SOUTH, true);
  t.pads[1]!.axes = [0, -1, 0, 0];
  assertEquals(t.tick(() => [p2.held("jump"), (p2.axis("move") as Vec2).y]), [true, 1]);
  const versionBefore = t.local.version;
  t.pads[1]!.connected = false;
  t.step(0);
  assertEquals(t.local.player(1)!.state, "deviceLost");
  assertEquals(t.local.player(1)!.device, { kind: "gamepad", pad: 1 });
  assertEquals(t.events.lost.read(), [{ slot: 1 }]);
  assertEquals(t.local.version > versionBefore, true);
  assertEquals(t.tick(() => [p2.held("jump"), (p2.axis("move") as Vec2).y]), [false, 0]);
  // Reconnected with nothing pressed: still lost and neutral (its adapter reads nothing).
  t.button(1, SOUTH, false);
  t.pads[1]!.axes = [0, -1, 0, 0];
  t.pads[1]!.connected = true;
  assertEquals(t.tick(() => [p2.held("jump"), (p2.axis("move") as Vec2).y]), [false, 0]);
  assertEquals(t.local.player(1)!.state, "deviceLost");
});

Deno.test("a button on an unowned pad restores the lost Player instead of joining", () => {
  const t = twoPlayers();
  t.pads[1] = null; // unplugged: getGamepads() reports null at that index
  t.step(0);
  assertEquals(t.local.player(1)!.state, "deviceLost");
  t.button(2, SOUTH, true);
  t.step(0);
  assertEquals(t.local.count, 2); // no join while a Player is lost
  assertEquals(t.local.player(1)!.state, "active");
  assertEquals(t.local.player(1)!.device, { kind: "gamepad", pad: 2 });
  assertEquals(t.events.restored.read(), [{ slot: 1, device: { kind: "gamepad", pad: 2 } }]);
  const p2 = t.local.input(1)!;
  // The restoring press is suppressed until released.
  assertEquals(t.tick(() => p2.held("jump") || p2.pressed("jump")), false);
  t.button(2, SOUTH, false);
  t.step(0);
  t.button(2, SOUTH, true);
  assertEquals(t.tick(() => p2.pressed("jump")), true);
});

Deno.test("the lost Player's own pad coming back restores that Player", () => {
  const t = createLocalPlayersHarness({ max: 4 });
  t.tapPad(0);
  t.tapPad(1);
  t.tapPad(2);
  assertEquals(t.local.count, 3);
  t.pads[1]!.connected = false;
  t.pads[2]!.connected = false;
  t.step(0);
  assertEquals(t.events.lost.read(), [{ slot: 1 }, { slot: 2 }]);
  t.pads[2]!.connected = true;
  t.button(2, SOUTH, true);
  t.step(0);
  assertEquals(t.local.player(2)!.state, "active");
  assertEquals(t.local.player(1)!.state, "deviceLost");
});

Deno.test("slot 0 pinned to a pad can be lost; slot 0 alone (any) never is", () => {
  const alone = createLocalPlayersHarness({ max: 2 });
  alone.tapPad(0);
  alone.pads[0]!.connected = false;
  alone.step(0);
  assertEquals(alone.local.player(0)!.state, "active");
  assertEquals(alone.local.player(0)!.device, { kind: "any" });

  const t = twoPlayers();
  t.button(0, SOUTH, true);
  assertEquals(t.tick(() => t.input.held("jump")), true);
  t.pads[0]!.connected = false;
  t.step(0);
  assertEquals(t.local.player(0)!.state, "deviceLost");
  assertEquals(t.events.lost.read(), [{ slot: 0 }]);
  assertEquals(t.tick(() => t.input.held("jump")), false);
  t.button(0, SOUTH, false);
  t.pads[0]!.connected = true;
  t.step(0);
  assertEquals(t.local.player(0)!.state, "deviceLost");
  t.button(0, SOUTH, true);
  t.step(0);
  assertEquals(t.local.player(0)!.state, "active");
  // The restoring press is suppressed in slot 0's Input too.
  assertEquals(t.tick(() => t.input.held("jump")), false);
  assertEquals(t.local.player(0)!.device, { kind: "gamepad", pad: 0 });
});

Deno.test("leaving while lost frees the pad; slot 0 returns to any when alone", () => {
  const t = twoPlayers();
  t.pads[1]!.connected = false;
  t.step(0);
  t.local.leave(1);
  assertEquals(t.events.left.read(), [{ slot: 1 }]);
  assertEquals(t.local.count, 1);
  assertEquals(t.local.player(0)!.device, { kind: "any" });
  t.pads[1]!.connected = true;
  // Pad 1 is unowned again: its button joins a new Player 2 (lowest free slot).
  t.tapPad(1);
  assertEquals(t.local.player(1)?.device, { kind: "gamepad", pad: 1 });
});
