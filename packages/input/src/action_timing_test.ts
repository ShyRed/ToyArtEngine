import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { createTestInput } from "./testing/fakes.ts";

type TestInput = ReturnType<typeof createTestInput>;

/** Run `ticks` Ticks in one Frame and collect `read()` in each Tick. */
function eachTick<T>(t: TestInput, ticks: number, read: () => T): T[] {
  const seen: T[] = [];
  t.frame(ticks, () => seen.push(read()));
  return seen;
}

/** Hold Space for `ticks` Ticks (pressed before the first), then release it before the next Tick. */
function holdJump(t: TestInput, ticks: number): void {
  t.input.setButton("Space", true);
  t.frame(ticks);
  t.input.setButton("Space", false);
}

function thrown(fn: () => unknown): ToyArtError {
  const error = assertThrows(fn);
  assert(isToyArtError(error), String(error));
  return error;
}

Deno.test("pressedWithin(0.12): true in the press Tick and the 7 Ticks after it at 60 Hz, false in the 8th", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  const seen = eachTick(t, 9, () => t.input.pressedWithin("jump", 0.12));
  assertEquals(seen, [true, true, true, true, true, true, true, true, false]);
});

Deno.test("pressedWithin uses timer.windowTicks: 0 s is the press Tick only; 30 Hz gives 3 Ticks for 0.12 s", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  assertEquals(eachTick(t, 2, () => t.input.pressedWithin("jump", 0)), [true, false]);

  const slow = createTestInput({}, 30);
  slow.input.setButton("Space", true);
  slow.input.setButton("Space", false);
  const seen = eachTick(slow, 5, () => slow.input.pressedWithin("jump", 0.12));
  assertEquals(seen, [true, true, true, true, false]);
});

Deno.test("pressedWithin: each new press restarts the window; NaN and negative windows are empty", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  t.input.setButton("Space", false);
  t.frame(5);
  t.input.setButton("Space", true);
  assertEquals(eachTick(t, 1, () => t.input.pressedWithin("jump", 0.05)), [true]);
  assertEquals(eachTick(t, 1, () => t.input.pressedWithin("jump", Number.NaN)), [false]);
  assertEquals(eachTick(t, 1, () => t.input.pressedWithin("jump", -1)), [false]);
});

Deno.test("consume: pressedWithin is false until the next press; other reads are unchanged", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  t.frame(1, () => {
    assert(t.input.pressedWithin("jump", 0.12));
    t.input.consume("jump");
    assert(!t.input.pressedWithin("jump", 0.12), "consumed in the same Tick");
    assert(t.input.pressed("jump") && t.input.held("jump"), "consume only affects pressedWithin");
  });
  assertEquals(eachTick(t, 3, () => t.input.pressedWithin("jump", 0.12)), [false, false, false]);
  t.input.setButton("Space", false);
  t.frame(1);
  t.input.setButton("Space", true);
  assertEquals(eachTick(t, 1, () => t.input.pressedWithin("jump", 0.12)), [true]);
  // Consuming an Action that was never pressed is harmless.
  t.frame(1, () => t.input.consume("interact"));
});

Deno.test("TAE3009: consume from a frame phase or outside phases", () => {
  const t = createTestInput();
  const outside = thrown(() => t.input.consume("jump"));
  assertEquals(outside.code, "TAE3009");
  assert(outside.message.includes("outside phases"), outside.message);
  t.world.phase = "preRender";
  const framePhase = thrown(() => t.input.consume("jump"));
  assertEquals(framePhase.code, "TAE3009");
  assert(framePhase.message.includes("preRender"), framePhase.message);
  t.world.phase = null;
  assertEquals(thrown(() => t.input.consume("jmup" as never)).code, "TAE3001");
});

Deno.test("heldFor: seconds held including this Tick; 0 when not held", () => {
  const t = createTestInput();
  assertEquals(eachTick(t, 1, () => t.input.heldFor("jump")), [0]);
  t.input.setButton("Space", true);
  const held = eachTick(t, 3, () => t.input.heldFor("jump"));
  assertAlmostEquals(held[0], 1 / 60, 1e-12);
  assertAlmostEquals(held[2], 3 / 60, 1e-12);
  t.input.setButton("Space", false);
  assertEquals(eachTick(t, 1, () => t.input.heldFor("jump")), [0]);
});

Deno.test("tapped: released after at most tapSeconds (12 Ticks at 60 Hz); 13 Ticks is a hold", () => {
  const t = createTestInput();
  holdJump(t, 12);
  assertEquals(eachTick(t, 2, () => t.input.tapped("jump")), [true, false]);
  t.frame(30);
  holdJump(t, 13);
  assertEquals(eachTick(t, 1, () => t.input.tapped("jump")), [false]);
});

Deno.test("tapped: a one-Tick tap (down and up between two Ticks) counts", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  t.input.setButton("Space", false);
  t.frame(1, () => {
    assertEquals([t.input.pressed("jump"), t.input.released("jump")], [true, true]);
    assert(t.input.tapped("jump"));
  });
});

Deno.test("tapSeconds option: 0.05 s allows 3 Ticks at 60 Hz", () => {
  const t = createTestInput({ tapSeconds: 0.05 });
  holdJump(t, 3);
  assertEquals(eachTick(t, 1, () => t.input.tapped("jump")), [true]);
  holdJump(t, 4);
  assertEquals(eachTick(t, 1, () => t.input.tapped("jump")), [false]);
});

Deno.test("doubleTapped: the second tap's press at most doubleTapSeconds (18 Ticks) after the first's", () => {
  const t = createTestInput();
  holdJump(t, 2); // press Tick 0
  t.frame(15); // release seen in Tick 2; Ticks 2..16
  holdJump(t, 2); // press Tick 17 (17 Ticks after the first press)
  assertEquals(
    eachTick(t, 1, () => [t.input.tapped("jump"), t.input.doubleTapped("jump")]),
    [[true, true]],
  );

  const late = createTestInput();
  holdJump(late, 2); // press Tick 0
  late.frame(17); // Ticks 2..18
  holdJump(late, 2); // press Tick 19
  assertEquals(
    eachTick(late, 1, () => [late.input.tapped("jump"), late.input.doubleTapped("jump")]),
    [[true, false]],
  );
});

Deno.test("doubleTapped: a hold between two taps is not a tap", () => {
  const t = createTestInput();
  holdJump(t, 1);
  t.frame(1);
  holdJump(t, 20);
  assertEquals(eachTick(t, 1, () => t.input.doubleTapped("jump")), [false]);
});

Deno.test("chordPressed: true in the Tick the last Action goes down, in any order", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  assertEquals(eachTick(t, 2, () => t.input.chordPressed("jump", "interact")), [false, false]);
  t.input.setButton("KeyE", true);
  assertEquals(eachTick(t, 2, () => t.input.chordPressed("jump", "interact")), [true, false]);
  assertEquals(eachTick(t, 1, () => t.input.chordPressed("interact", "jump")), [false]);
  t.input.setButton("KeyE", false);
  t.frame(1);
  t.input.setButton("KeyE", true);
  assertEquals(eachTick(t, 1, () => t.input.chordPressed("interact", "jump")), [true]);
});

Deno.test("chordPressed with three Actions; both going down in the same Tick counts", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  t.input.setButton("KeyE", true);
  assertEquals(eachTick(t, 1, () => t.input.chordPressed("jump", "interact", "dash")), [false]);
  t.input.setButton("ShiftLeft", true);
  assertEquals(eachTick(t, 1, () => t.input.chordPressed("jump", "dash", "interact")), [true]);

  const same = createTestInput();
  same.input.setButton("Space", true);
  same.input.setButton("KeyE", true);
  assertEquals(eachTick(same, 1, () => same.input.chordPressed("jump", "interact")), [true]);
  // A one-Tick tap is not held, so it completes no chord.
  same.input.setButton("ShiftLeft", true);
  same.input.setButton("ShiftLeft", false);
  assertEquals(eachTick(same, 1, () => same.input.chordPressed("jump", "dash")), [false]);
});

Deno.test("modifiers read from a frame phase report the last latched Tick", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  t.input.setButton("Space", false);
  t.frame(1);
  t.world.phase = "preRender";
  assert(t.input.tapped("jump"));
  assert(t.input.pressedWithin("jump", 0));
  t.world.phase = null;
  // A Frame without Ticks does not move the modifiers.
  t.frame(0);
  t.world.phase = "render";
  assert(t.input.tapped("jump"));
  t.world.phase = null;
});

Deno.test("injected presses drive the modifiers like devices", () => {
  const t = createTestInput();
  t.input.press("jump", { ticks: 2 });
  const seen = eachTick(t, 3, () => [t.input.heldFor("jump") > 0, t.input.tapped("jump")]);
  assertEquals(seen, [[true, false], [true, false], [false, true]]);
});
