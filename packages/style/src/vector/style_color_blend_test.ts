import { assertAlmostEquals } from "@std/assert";
import { dioramaPreset } from "../presets/diorama.ts";
import { SHIPPED_PALETTES } from "../presets/palettes.ts";
import { storybookPreset } from "../presets/storybook.ts";
import { createStyleRegistry } from "../style_registry.ts";
import { createStyleState } from "../style_state.ts";
import { hexToOklab } from "./oklab.ts";
import { styleChannel } from "./style_layout.ts";

/** The Tick time style.evaluate reads (60 Hz). */
const CLOCK = { fixedDelta: 1 / 60 };

const rim = styleChannel("rim.color");
const lift = styleChannel("post.grade.lift");
const fog = styleChannel("fog.color");
const twilight = SHIPPED_PALETTES["storybook/twilight"];

function assertColor(vector: Readonly<Float64Array>, offset: number, expected: ArrayLike<number>) {
  for (let c = 0; c < 3; c++) assertAlmostEquals(vector[offset + c], expected[c], 1e-9);
}

function mix(a: string, b: string, t: number): number[] {
  const x = hexToOklab(a);
  const y = hexToOklab(b);
  return [0, 1, 2].map((c) => x[c] + (y[c] - x[c]) * t);
}

Deno.test('pushing { palette: "storybook/twilight" } at 0.5 moves rim, lift and fog halfway', () => {
  const state = createStyleState("storybook", [], createStyleRegistry());
  state.push({ palette: "storybook/twilight" }, { weight: 0.5 });
  state.evaluate(CLOCK, [], []);
  // Storybook's rim.color is the slot "rim"; lift and fog name the palette key "horizon".
  assertColor(state.vector, rim, mix("#FFFFFF", "#FFD1E8", 0.5));
  assertColor(state.vector, lift, mix(storybookPreset.palette.horizon, twilight.horizon, 0.5));
  assertColor(state.vector, fog, mix(storybookPreset.palette.horizon, twilight.horizon, 0.5));
  const slot = state.paletteVector.indexOf("hero-primary");
  assertColor(
    state.paletteVector.values,
    slot * 3,
    mix(storybookPreset.palette.slots["hero-primary"], twilight.slots["hero-primary"], 0.5),
  );
});

Deno.test("a hex StyleColor does not move with the palette", () => {
  const state = createStyleState(
    "storybook",
    [{ rim: { color: "#ABCDEF" } }],
    createStyleRegistry(),
  );
  state.push({ palette: "storybook/twilight" });
  state.evaluate(CLOCK, [], []);
  assertColor(state.vector, rim, hexToOklab("#ABCDEF"));
});

Deno.test("a layer that sets a StyleColor resolves it against its own palette, then below", () => {
  const state = createStyleState("storybook", [], createStyleRegistry());
  state.push({ rim: { color: "cloud" }, palette: { slots: { cloud: "#102030" } } });
  state.push({ fog: { color: "ink" } }, { id: "fog-ink" });
  state.evaluate(CLOCK, [], []);
  assertColor(state.vector, rim, hexToOklab("#102030"));
  assertColor(state.vector, fog, hexToOklab(storybookPreset.palette.ink));
  // The reference string switched with the layer (weight >= 0.5).
  if (state.preset.rim.color !== "cloud") throw new Error(state.preset.rim.color);
});

Deno.test("a blend of Diorama and Storybook rims is the OKLab mean", () => {
  const state = createStyleState(
    { blend: { diorama: 0.5, storybook: 0.5 } },
    [],
    createStyleRegistry(),
  );
  assertColor(
    state.vector,
    rim,
    mix(dioramaPreset.palette.slots.rim, storybookPreset.palette.slots.rim, 0.5),
  );
});
