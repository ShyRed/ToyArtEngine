import { assertEquals } from "@std/assert";
import { LevelDrawHold } from "./level_draw_hold.ts";

Deno.test("LevelDrawHold: a new Level holds the draw until its warm-up is done", () => {
  let level = "";
  const hold = new LevelDrawHold(() => level);
  assertEquals(hold.held(), false, "no Level: draws");
  level = "level.a";
  assertEquals(hold.held(), true, "the first Frame of a new Level holds");
  assertEquals(hold.held(), true, "and keeps holding");
  const warmUp = hold.warmUpStarted();
  assertEquals(hold.held(), true, "while its warm-up runs");
  hold.warmedUp(warmUp);
  assertEquals(hold.held(), false, "draws resume once the warm-up is done");
});

Deno.test("LevelDrawHold: an older Level's warm-up does not release a newer Level", () => {
  let level = "level.a";
  const reading = new LevelDrawHold(() => level);
  // A backend created after its Level loaded (device loss recovery) holds nothing.
  assertEquals(reading.held(), false);
  level = "level.b";
  assertEquals(reading.held(), true);
  const warmUpB = reading.warmUpStarted();
  level = "level.c";
  reading.warmedUp(warmUpB);
  assertEquals(reading.held(), true, "level.c still waits for its own warm-up");
  reading.warmedUp(reading.warmUpStarted());
  assertEquals(reading.held(), false);
});

Deno.test("LevelDrawHold: a warm-up before the first held Frame leaves nothing held", () => {
  let level = "";
  const hold = new LevelDrawHold(() => level);
  level = "level.a";
  // The engine's prewarm may run before any draw saw the Level (a skipped Frame).
  hold.warmedUp(hold.warmUpStarted());
  assertEquals(hold.held(), false);
  // Loading the same Level again holds nothing either.
  assertEquals(hold.held(), false);
});
