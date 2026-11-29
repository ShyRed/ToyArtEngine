import { assert, assertEquals } from "@std/assert";
import { keycapMetrics } from "./glyph_shapes.ts";

Deno.test("keycap labels: 18 units for one or two characters, 14 for longer labels", () => {
  assertEquals(keycapMetrics("E").size, 18);
  assertEquals(keycapMetrics("F1").size, 18);
  assertEquals(keycapMetrics("Left Shift").size, 14);
});

Deno.test("a keycap is at least square and grows with its label, never squeezing the text", () => {
  assertEquals(keycapMetrics("E").width, 32);
  const long = keycapMetrics("Leertaste");
  // Roughly 0.62 em per character plus padding: the label fits inside the cap.
  assert(long.width >= 9 * long.size * 0.62 + 14);
});
