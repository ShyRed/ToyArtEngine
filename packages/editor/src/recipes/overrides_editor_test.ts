/**
 * The overrides inspector keeps typed numbers inside the param's range (M11 contract §13.3), so an
 * out-of-range entry never makes the Recipe fail to resolve.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { FieldDef } from "@toyart/core";
import { clampToField } from "./overrides_editor.tsx";

Deno.test("typed override numbers are clamped to the param's min and max", () => {
  const ranged: FieldDef = { kind: "number", default: 1, min: 0.5, max: 4 };
  assertEquals(clampToField(ranged, 9), 4);
  assertEquals(clampToField(ranged, -2), 0.5);
  assertEquals(clampToField(ranged, 2.25), 2.25);
  const floor: FieldDef = { kind: "integer", default: 3, min: 1 };
  assertEquals(clampToField(floor, 0), 1);
  assertEquals(clampToField(floor, 500), 500);
});
