import { assert, assertEquals, assertNotStrictEquals, assertThrows } from "@std/assert";
import { isToyArtError, type World } from "@toyart/core";
import { dioramaPreset } from "./presets/diorama.ts";
import { createStylePlugin } from "./style_plugin.ts";
import type { StylePreset, StylePresetId } from "./style_preset.ts";
import type { StyleState } from "./style_state.ts";

/** The Resource's create function only needs a World for its signature. */
const world = {} as World;

function createState(options: Parameters<typeof createStylePlugin>[0]): StyleState {
  const plugin = createStylePlugin(options);
  return plugin.resources[0].create(world) as StyleState;
}

Deno.test('createStylePlugin is Plugin "style" with the one Resource "style"', () => {
  const plugin = createStylePlugin({ style: "diorama" });
  assertEquals(plugin.kind, "plugin");
  assertEquals(plugin.name, "style");
  assertEquals(plugin.resources.map((resource) => resource.name), ["style"]);
  assertEquals(plugin.components, []);
  assertEquals(Object.keys(plugin.systems), []);
});

Deno.test("the style Resource starts with the resolved preset at version 1", () => {
  const state = createState({ style: "diorama", overrides: [{ post: { grain: 0 } }] });
  assertEquals(state.version, 1);
  assertEquals(state.preset.post.grain, 0);
  assertEquals(state.preset.camera, dioramaPreset.camera);
});

Deno.test("the preset in the Resource is deeply frozen", () => {
  const state = createState({ style: "diorama" });
  assert(Object.isFrozen(state.preset));
  assert(Object.isFrozen(state.preset.palette.slots));
  assertThrows(() => {
    (state.preset.rim as { intensity: number }).intensity = 1;
  }, TypeError);
});

Deno.test("set replaces the style and bumps version", () => {
  const state = createState({ style: "diorama" });
  const before = state.preset;
  state.set("diorama", [{ rim: { intensity: 0.6 } }]);
  assertEquals(state.version, 2);
  assertEquals(state.preset.rim.intensity, 0.6);
  assertEquals(before.rim.intensity, 0.35, "the old preset object never changes");
  assert(Object.isFrozen(state.preset));
  state.set({ ...structuredClone(dioramaPreset), id: "custom" } as StylePreset);
  assertEquals([state.version, state.preset.id], [3, "custom"]);
});

Deno.test("a failed set throws and keeps the preset and version", () => {
  const state = createState({ style: "diorama" });
  const before = state.preset;
  const error = assertThrows(() => state.set("diorama", [{ shading: { mode: "toon" } }]));
  assert(isToyArtError(error, "TAE4001"));
  assertThrows(() => state.set("storybook" as StylePresetId));
  assertEquals(state.version, 1);
  assertEquals(state.preset === before, true);
});

Deno.test("an invalid style fails when the Plugin is created, not later", () => {
  const unknown = assertThrows(() => createStylePlugin({ style: "storybok" as StylePresetId }));
  assert(isToyArtError(unknown, "TAE4003"));
  const invalid = assertThrows(() =>
    createStylePlugin({ style: "diorama", overrides: [{ camera: { near: 500 } }] })
  );
  assert(isToyArtError(invalid, "TAE4001"));
  const paletteId = assertThrows(() =>
    createStylePlugin({ style: "diorama", overrides: [{ palette: "storybook/twilight" }] })
  );
  assert(isToyArtError(paletteId, "TAE4004"));
});

Deno.test("each World gets its own StyleState", () => {
  const plugin = createStylePlugin({ style: "diorama" });
  const first = plugin.resources[0].create(world) as StyleState;
  const second = plugin.resources[0].create(world) as StyleState;
  assertNotStrictEquals(first, second);
  assertNotStrictEquals(first.preset, second.preset);
  first.set("diorama", [{ post: { grain: 0 } }]);
  assertEquals([first.version, second.version], [2, 1]);
  assertEquals(second.preset.post.grain, 0.025);
});
