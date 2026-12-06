/**
 * Join detection (M20 §4.1, exit criterion 2): a join button on an unused fake pad joins within the
 * same poll, the joining press is suppressed in the new Input, pad 1 never reaches slot 0's Input
 * once pinned, only rising edges join, keyboard joins and the keyboard split.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Vec2 } from "@toyart/core";
import { createLocalPlayersHarness, SOUTH, START } from "../testing/local_players_harness.ts";

/** Makes pad 0 slot 0's pad (a tap polled while slot 0 plays alone). */
function slot0UsesPad0(t: ReturnType<typeof createLocalPlayersHarness>): void {
  t.tapPad(0);
  assertEquals(t.input.device, "gamepad");
}

Deno.test("a button on an unused pad joins Player 2 within the same poll", () => {
  const t = createLocalPlayersHarness({ max: 2 });
  slot0UsesPad0(t);
  t.button(1, SOUTH, true);
  t.step(0); // one Frame: input.poll sees the edge
  assertEquals(t.local.count, 2);
  const joined = t.local.player(1)!;
  assertEquals(joined.device, { kind: "gamepad", pad: 1 });
  assertEquals(joined.state, "active");
  assertEquals(t.events.joined.read(), [{ slot: 1, device: { kind: "gamepad", pad: 1 } }]);
  // Slot 0 is pinned to the pad it used.
  assertEquals(t.local.player(0)!.device, { kind: "gamepad", pad: 0 });
  // The joining press never becomes a press in Player 2's Input, in Frame or Tick view.
  assertEquals(joined.input.pressed("jump"), false);
  assertEquals(joined.input.held("jump"), false);
  assertEquals(t.tick(() => joined.input.pressed("jump") || joined.input.held("jump")), false);
  // Released and pressed again, it is a press.
  t.button(1, SOUTH, false);
  t.step(0);
  t.button(1, SOUTH, true);
  assertEquals(t.tick(() => joined.input.pressed("jump")), true);
});

Deno.test("Start joins too; the new Player's joinTick is the Tick of its first latch", () => {
  const t = createLocalPlayersHarness({ max: 3 });
  slot0UsesPad0(t);
  t.step(5);
  const expected = t.world.resource("time").tick;
  t.button(2, START, true);
  t.step(0);
  assertEquals(t.local.player(1)?.device, { kind: "gamepad", pad: 2 });
  assertEquals(t.local.player(1)?.joinTick, expected);
});

Deno.test("pad 1 never reaches slot 0's Input once pinned, and pad 0 never reaches Player 2", () => {
  const t = createLocalPlayersHarness({ max: 2 });
  slot0UsesPad0(t);
  t.step(1); // the tap's own Tick
  const slot0Presses: boolean[] = [];
  const slot0Moves: Vec2[] = [];
  t.everyTick(() => {
    slot0Presses.push(t.input.pressed("jump") || t.input.held("jump"));
    const move = t.input.axis("move") as Vec2;
    slot0Moves.push({ x: move.x, y: move.y });
  });
  t.button(1, SOUTH, true); // joins: slot 0 must not see this press either
  t.step(1);
  const p2 = t.local.input(1)!;
  t.button(1, SOUTH, false);
  t.step(1);
  t.pads[1]!.axes = [1, 0, 0, 0];
  t.button(1, SOUTH, true);
  t.step(2);
  t.everyTick(null);
  assertEquals(slot0Presses.every((pressed) => !pressed), true);
  assertEquals(slot0Moves.every((move) => move.x === 0 && move.y === 0), true);
  assertEquals(t.tick(() => p2.held("jump")), true);
  // Pad 0 drives slot 0 only.
  t.button(1, SOUTH, false);
  t.pads[1]!.axes = [0, 0, 0, 0];
  t.button(0, SOUTH, true);
  t.pads[0]!.axes = [0, -1, 0, 0];
  const reads = t.tick(() => ({
    slot0: t.input.held("jump"),
    p2: p2.held("jump"),
    p2Move: (p2.axis("move") as Vec2).y,
  }));
  assertEquals(reads, { slot0: true, p2: false, p2Move: 0 });
});

Deno.test("only rising edges join: a held button does not join when joining opens", () => {
  const t = createLocalPlayersHarness({ max: 3 });
  slot0UsesPad0(t);
  t.tapPad(1); // Player 2; slot 0 is pinned to pad 0, so pad 2 belongs to nobody
  t.local.joining = false;
  t.button(2, SOUTH, true);
  t.step(0);
  assertEquals(t.local.count, 2);
  t.local.joining = true;
  t.step(0);
  assertEquals(t.local.count, 2);
  t.button(2, SOUTH, false);
  t.step(0);
  t.button(2, SOUTH, true);
  t.step(0);
  assertEquals(t.local.count, 3);
});

Deno.test("no joins when full; slot 0's own pad and an untouched slot 0 never join", () => {
  const t = createLocalPlayersHarness({ max: 2 });
  // Nothing used yet: the first pad press is slot 0's, as in M01.
  t.button(1, SOUTH, true);
  t.step(0);
  assertEquals(t.local.count, 1);
  assertEquals(t.input.device, "gamepad");
  t.button(1, SOUTH, false);
  t.step(0);
  // Slot 0's own pad again: still slot 0.
  t.tapPad(1);
  assertEquals(t.local.count, 1);
  t.tapPad(0);
  assertEquals(t.local.count, 2);
  t.tapPad(2);
  assertEquals(t.local.count, 2);
  assertEquals(t.local.player(0)!.device, { kind: "gamepad", pad: 1 });
});

Deno.test("a menuConfirm key joins a keyboard Player when slot 0 plays on a pad", () => {
  const t = createLocalPlayersHarness({ max: 3 });
  slot0UsesPad0(t);
  t.keyDown("Enter");
  t.step(0);
  assertEquals(t.local.player(1)?.device, { kind: "keyboard" });
  t.keyUp("Enter");
  // Keys now reach Player 2 only.
  t.keyDown("Space");
  const reads = t.tick(() => ({ p2: t.local.input(1)!.held("jump"), slot0: t.input.held("jump") }));
  assertEquals(reads, { p2: true, slot0: false });
});

Deno.test("keys while slot 0 plays on the keyboard do not join (slot 0 holds the keyboard)", () => {
  const t = createLocalPlayersHarness({ max: 3 });
  t.keyDown("Space");
  t.step(0);
  t.keyUp("Space");
  t.keyDown("Enter");
  t.step(0);
  assertEquals(t.local.count, 1);
});

Deno.test("keyboard split: Enter halves the keyboard, leaving restores slot 0's Bindings", () => {
  const t = createLocalPlayersHarness({ max: 3 });
  t.keyDown("KeyW");
  t.step(0);
  t.keyUp("KeyW");
  t.tapPad(1); // slot 0 is on the keyboard: pad 1 joins Player 2, slot 0 pins to the keyboard
  assertEquals(t.local.player(0)!.device, { kind: "keyboard" });
  assertEquals(t.local.player(1)!.device, { kind: "gamepad", pad: 1 });
  t.keyDown("Enter");
  t.step(0);
  t.keyUp("Enter");
  assertEquals(t.local.player(2)!.device, { kind: "keyboard", preset: "keyboardRightHand" });
  assertEquals(t.local.player(0)!.device, { kind: "keyboard", preset: "keyboardLeftHand" });
  assertEquals(t.input.bindings.preset, "keyboardLeftHand");
  // The halves stay apart: ArrowUp moves Player 3 only, KeyW slot 0 only.
  t.keyDown("ArrowUp");
  t.keyDown("KeyW");
  const moves = t.tick(() => ({
    slot0: (t.input.axis("move") as Vec2).y,
    p3: (t.local.input(2)!.axis("move") as Vec2).y,
  }));
  assertEquals(moves, { slot0: 1, p3: 1 });
  t.keyUp("KeyW");
  const onlyP3 = t.tick(() => (t.input.axis("move") as Vec2).y);
  assertEquals(onlyP3, 0);
  t.local.leave(2);
  assertEquals(t.local.player(0)!.device, { kind: "keyboard" });
  assertEquals(t.input.bindings.preset, "default");
  assert(t.input.bindings.of("move").length > 1);
});
