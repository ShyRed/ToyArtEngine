import { assert, assertEquals } from "@std/assert";
import { captureLogs, setLogLevel } from "@toyart/core";
import { dioramaPreset } from "../presets/diorama.ts";
import { storybookPreset } from "../presets/storybook.ts";
import { createStyleRegistry } from "../style_registry.ts";
import { createStyleState } from "../style_state.ts";
import { hexToOklab } from "./oklab.ts";
import { MISSING_COLOR } from "./palette_vector.ts";

/** The Tick time style.evaluate reads (60 Hz). */
const CLOCK = { fixedDelta: 1 / 60 };

function slotValue(state: ReturnType<typeof createStyleState>, slot: string): number[] {
  const index = state.paletteVector.indexOf(slot);
  return Array.from(state.paletteVector.values.subarray(index * 3, index * 3 + 3));
}

Deno.test("the Palette Vector holds the union of every contributor's slots", () => {
  const state = createStyleState(
    { blend: { diorama: 0.5, storybook: 0.5 } },
    [],
    createStyleRegistry(),
  );
  const names = new Set([
    ...Object.keys(dioramaPreset.palette.slots),
    ...Object.keys(storybookPreset.palette.slots),
  ]);
  assertEquals(state.paletteVector.slotCount, names.size);
  for (const name of names) assert(state.paletteVector.indexOf(name) >= 0, name);
  assertEquals(state.paletteVector.indexOf("no-such-slot"), -1);
});

Deno.test("a slot missing from a layer keeps the value below it", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  state.push({ palette: { slots: { coral: "#112233" } } });
  state.evaluate(CLOCK, [], []);
  assertEquals(slotValue(state, "coral"), Array.from(hexToOklab("#112233")));
  assertEquals(
    slotValue(state, "canopy"),
    Array.from(hexToOklab(dioramaPreset.palette.slots.canopy)),
  );
});

Deno.test("layoutVersion bumps only when a new slot name appears", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  assertEquals(state.layoutVersion, 1);
  state.push({ palette: { slots: { coral: "#112233" } } });
  state.set("diorama", [{ post: { grain: 0 } }]);
  state.evaluate(CLOCK, [], []);
  assertEquals(state.layoutVersion, 1);
  const canopy = state.paletteVector.indexOf("canopy");
  state.push({ palette: { slots: { lava: "#FF5500" } } }, { id: "lava" });
  assertEquals(state.layoutVersion, 2);
  assertEquals(state.paletteVector.indexOf("canopy"), canopy, "indices are stable");
  state.evaluate(CLOCK, [], []);
  const lava = state.paletteVector.indexOf("lava");
  assertEquals(slotValue(state, "lava"), Array.from(hexToOklab("#FF5500")));
  // The new slot does not smear from black: previous equals current in its first Tick.
  assertEquals(
    Array.from(state.paletteVector.previous.subarray(lava * 3, lava * 3 + 3)),
    slotValue(state, "lava"),
  );
});

Deno.test("a slot no contributor defines resolves to MISSING_COLOR and logs TAE4002 once", () => {
  setLogLevel("style", "debug");
  const logs = captureLogs();
  try {
    checkMissingSlot(logs.records);
  } finally {
    logs.dispose();
    setLogLevel("style", "info");
  }
});

function checkMissingSlot(records: readonly { message: string }[]) {
  const state = createStyleState("diorama", [], createStyleRegistry());
  const lava = state.push({ palette: { slots: { lava: "#FF5500" } } });
  state.evaluate(CLOCK, [], []);
  lava.release();
  state.evaluate(CLOCK, [], []);
  state.set("diorama", [{ post: { grain: 0 } }]);
  state.evaluate(CLOCK, [], []);
  assertEquals(slotValue(state, "lava"), Array.from(hexToOklab(MISSING_COLOR)));
  const missing = records.filter((record) => record.message.includes("TAE4002"));
  assertEquals(missing.length, 1);
  assert(missing[0].message.includes("lava"));
}
