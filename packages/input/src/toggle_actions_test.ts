/**
 * Hold-to-toggle (A11Y-07; M18 contract §13.6): `input.toggleActions` with `input.toggleMode` turns
 * presses into toggles, other Actions are unchanged, turning the mode off hands the Action back to
 * its controls, and a name that is not a button Action is TAE3022.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createTestInput } from "./testing/fakes.ts";

function setup() {
  const t = createTestInput({
    actions: { crouch: ["KeyC"] } as never,
    toggleActions: ["crouch"] as never,
  });
  const key = (code: string, down: boolean) => t.input.setButton(code, down);
  const crouch = () =>
    t.inTick(
      () => [
        t.input.pressed("crouch" as never),
        t.input.held("crouch" as never),
        t.input.released("crouch" as never),
      ],
    );
  return { ...t, key, crouch };
}

Deno.test("hold-to-toggle off: toggle Actions behave as ordinary held Actions", () => {
  const t = setup();
  assertEquals(t.input.toggleMode, false);
  t.key("KeyC", true);
  t.frame(1);
  assertEquals(t.crouch(), [true, true, false]);
  t.key("KeyC", false);
  t.frame(1);
  assertEquals(t.crouch(), [false, false, true]);
});

Deno.test("hold-to-toggle on: the first press holds, the second releases; others unchanged", () => {
  const t = setup();
  t.input.toggleMode = true;
  t.key("KeyC", true);
  t.key("Space", true);
  t.frame(1);
  assertEquals(t.crouch(), [true, true, false]);
  t.key("KeyC", false);
  t.key("Space", false);
  t.frame(1);
  assertEquals(t.crouch(), [false, true, false], "still held after the key went up");
  assertEquals(t.inTick(() => t.input.held("jump")), false, "jump is not a toggle Action");
  assertEquals(t.inTick(() => t.input.value("crouch" as never)), 1);
  t.frame(3);
  assert(t.inTick(() => t.input.heldFor("crouch" as never)) > 0);
  t.key("KeyC", true);
  t.frame(1);
  assertEquals(t.crouch(), [false, false, true], "the second press releases");
  t.key("KeyC", false);
  t.frame(1);
  assertEquals(t.crouch(), [false, false, false]);
});

Deno.test("turning hold-to-toggle off releases a toggled Action; releaseAll releases it too", () => {
  const t = setup();
  t.input.toggleMode = true;
  t.key("KeyC", true);
  t.key("KeyC", false);
  t.frame(1);
  assertEquals(t.crouch()[1], true);
  t.input.toggleMode = false;
  t.frame(1);
  assertEquals(t.crouch(), [false, false, true]);
  t.input.toggleMode = true;
  t.key("KeyC", true);
  t.key("KeyC", false);
  t.frame(1);
  t.input.releaseAll();
  t.frame(1);
  assertEquals(t.crouch()[1], false);
});

Deno.test("TAE3022: toggleActions names an Axis or an unknown Action (every problem at once)", () => {
  const error = assertThrows(() =>
    createTestInput({ toggleActions: ["move", "nope", "jump"] as never })
  );
  assert(isToyArtError(error, "TAE3022"), String(error));
  assertEquals(error.problems.map((problem) => problem.path), [
    "input.toggleActions[0]",
    "input.toggleActions[1]",
  ]);
  assert(error.message.includes("move"));
});
