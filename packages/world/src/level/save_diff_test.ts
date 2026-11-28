/**
 * Field diffs of a Level save (M04 §6.8, D4): a variant whose tag an instance patch changed is
 * written in its short form (the tag plus non-default fields), because merging a patch with a new
 * tag starts from that case's defaults; a variant with the same tag keeps its full changed value.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { field, type Fields } from "@toyart/core";
import { diffFields } from "./save_diff.ts";

/** A movement-like variant: two cases with different defaults. */
const FIELDS: Fields = {
  movement: field.variant("mode", {
    walk: { speed: field.number({ default: 2 }), turn: field.number({ default: 1 }) },
    swim: { speed: field.number({ default: 5 }), depth: field.number({ default: 3 }) },
  }, { default: "walk" }),
  label: field.string({ default: "" }),
};

Deno.test("a changed variant tag is written as the tag plus its non-default fields", () => {
  const live = { movement: { mode: "swim", speed: 5, depth: 3 }, label: "" };
  const expected = { movement: { mode: "walk", speed: 2, turn: 1 }, label: "" };
  // Compact form of the live data: every swim field is at its default.
  assertEquals(diffFields(FIELDS, live, expected, { movement: { mode: "swim" } }), {
    movement: { mode: "swim" },
  });
  const deeper = { movement: { mode: "swim", speed: 5, depth: 7 }, label: "" };
  assertEquals(diffFields(FIELDS, deeper, expected, { movement: { mode: "swim", depth: 7 } }), {
    movement: { mode: "swim", depth: 7 },
  });
});

Deno.test("without a compact form a changed tag falls back to the tag alone (the default case)", () => {
  const live = { movement: { mode: "walk", speed: 2, turn: 1 }, label: "" };
  const expected = { movement: { mode: "swim", speed: 5, depth: 3 }, label: "" };
  // The compact encoder omits a default-case variant with default fields.
  assertEquals(diffFields(FIELDS, live, expected, {}), { movement: { mode: "walk" } });
});

Deno.test("a same-tag variant change and plain fields are written as before", () => {
  const live = { movement: { mode: "walk", speed: 4, turn: 1 }, label: "crate" };
  const expected = { movement: { mode: "walk", speed: 2, turn: 1 }, label: "" };
  assertEquals(diffFields(FIELDS, live, expected, { movement: { mode: "walk", speed: 4 } }), {
    movement: { mode: "walk", speed: 4, turn: 1 },
    label: "crate",
  });
});
