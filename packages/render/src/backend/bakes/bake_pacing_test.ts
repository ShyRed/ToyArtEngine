import { assertEquals } from "@std/assert";
import { BAKE_FRAME_BUDGET_MS, bakeRestFrames } from "./bake_pacing.ts";

Deno.test("a bake within the Frame budget rests no Frame; a longer one spreads to the budget", () => {
  assertEquals(BAKE_FRAME_BUDGET_MS, 3);
  assertEquals(bakeRestFrames(0), 0);
  assertEquals(bakeRestFrames(3), 0);
  assertEquals(bakeRestFrames(4), 1);
  assertEquals(bakeRestFrames(9), 2);
  assertEquals(bakeRestFrames(1500), 499);
  assertEquals(bakeRestFrames(Number.NaN), 0);
});
