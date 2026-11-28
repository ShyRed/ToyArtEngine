/**
 * `createGame({ style })` (M03 contract §12.1, STY-04) and the first half of exit criterion 3:
 * `style: { blend: { diorama: 0.7, storybook: 0.3 }, overrides }` resolves, headless and in a
 * browser Game, to the channel-by-channel mix 0.7·Diorama + 0.3·Storybook (OKLab colors per float,
 * circular mean for angles, weights linear), with the overrides on top; `styleOverrides` still
 * apply after the spec's own overrides; the other style options reach the registry.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import {
  createGame,
  dioramaPreset,
  type Game,
  isToyArtError,
  setLogLevel,
  SHIPPED_PALETTES,
  STYLE_LAYOUT,
  styleChannel,
  type StyleSpec,
} from "../mod.ts";

/** The headless Game's default log level is global; tests put it back. */
function restoreLogLevels(): void {
  setLogLevel("*", "info");
}

/** The Style Vector of a headless Game created with `style` (copied; the Game is stopped). */
function vectorOf(style: StyleSpec): Float64Array {
  const game = createGame({ headless: true, style });
  try {
    return Float64Array.from(game.style.vector);
  } finally {
    game.stop();
    restoreLogLevels();
  }
}

/** Difference of two angles in degrees, wrapped to [-180, 180). */
function angleDelta(a: number, b: number): number {
  return ((a - b + 540) % 360) - 180;
}

/**
 * Assert `actual` = 0.7·`d` + 0.3·`s` channel by channel. Branch-local channels (post.dof.*
 * variant cases) blend only among contributors that have the branch (§4.3), so they are checked
 * by `style/src/vector/blend_vectors_test.ts`, not here.
 */
function assertMix(actual: Float64Array, d: Float64Array, s: Float64Array, skip: Set<string>) {
  let checked = 0;
  for (const channel of STYLE_LAYOUT.channels) {
    if (channel.branch !== undefined || skip.has(channel.path)) continue;
    const width = channel.kind === "color" ? 3 : 1;
    for (let i = 0; i < width; i++) {
      const at = channel.offset + i;
      if (channel.kind === "angle") {
        // Two contributors: the shortest-path lerp from the first by the second's share (§4.3).
        const expected = d[at] + 0.3 * angleDelta(s[at], d[at]);
        assertAlmostEquals(angleDelta(actual[at], expected), 0, 1e-6, channel.path);
      } else {
        assertAlmostEquals(actual[at], 0.7 * d[at] + 0.3 * s[at], 1e-6, `${channel.path}[${i}]`);
      }
      checked++;
    }
  }
  assert(checked > 400, `checked ${checked} floats`);
}

const OUTLINE_WIDTH = "outline.widthPx";
const VIGNETTE = "post.vignette.intensity";

Deno.test("exit criterion 3 (headless): a 0.7/0.3 Preset Blend is the channel-by-channel mix, overrides on top", () => {
  const diorama = vectorOf("diorama");
  const storybook = vectorOf("storybook");
  const blended = vectorOf({
    blend: { diorama: 0.7, storybook: 0.3 },
    overrides: { outline: { widthPx: 3.5 } },
  });
  assertMix(blended, diorama, storybook, new Set([OUTLINE_WIDTH]));
  assertEquals(blended[styleChannel(OUTLINE_WIDTH)], 3.5, "the spec's override wins");
  // Unnormalized weights mean the same blend.
  assertEquals(
    vectorOf({ blend: { diorama: 7, storybook: 3 } }),
    vectorOf({
      blend: { diorama: 0.7, storybook: 0.3 },
    }),
  );
});

Deno.test("exit criterion 3 (browser Game, created without a DOM): the same mix", () => {
  const diorama = vectorOf("diorama");
  const storybook = vectorOf("storybook");
  const game: Game = createGame({
    container: "#unused",
    urlOptions: false,
    style: { blend: { diorama: 0.7, storybook: 0.3 }, overrides: [{ outline: { widthPx: 3.5 } }] },
  });
  try {
    assertEquals(game.kind, "browser");
    assertMix(Float64Array.from(game.style.vector), diorama, storybook, new Set([OUTLINE_WIDTH]));
    assertEquals(game.style.vector[styleChannel(OUTLINE_WIDTH)], 3.5);
    assertEquals(game.style.base.blend, { diorama: 0.7, storybook: 0.3 });
  } finally {
    game.stop();
  }
});

Deno.test("styleOverrides apply after the spec's own overrides", () => {
  const game = createGame({
    headless: true,
    style: { blend: { storybook: 1 }, overrides: { outline: { widthPx: 3.5 } } },
    styleOverrides: [{ outline: { widthPx: 4 } }, { post: { vignette: { intensity: 0.1 } } }],
  });
  try {
    assertEquals(game.style.vector[styleChannel(OUTLINE_WIDTH)], 4);
    assertAlmostEquals(game.style.vector[styleChannel(VIGNETTE)], 0.1, 1e-12);
    assertEquals(game.style.base.overrides, 3);
  } finally {
    game.stop();
    restoreLogLevels();
  }
});

Deno.test("stylePresets, palettes and styleLayers reach the Game's style registry", async () => {
  const game = createGame({
    headless: true,
    stylePresets: [{ ...structuredClone(dioramaPreset), id: "myLook" }],
    palettes: { "myGame/night": structuredClone(SHIPPED_PALETTES["storybook/twilight"]) },
    styleLayers: { night: { post: { vignette: { intensity: 0.6 } } } },
    style: { blend: { myLook: 0.5, storybook: 0.5 } },
  });
  try {
    assertEquals(game.style.base.blend, { myLook: 0.5, storybook: 0.5 });
    await game.start();
    game.style.set("storybook", [{ palette: "myGame/night" }]);
    const layer = game.style.push("night");
    assertEquals(layer.id, "night");
    game.step(1);
    assertAlmostEquals(game.style.vector[styleChannel(VIGNETTE)], 0.6, 1e-12);
  } finally {
    game.stop();
    restoreLogLevels();
  }
});

Deno.test("an invalid style option throws from createGame (TAE4003, TAE4005)", () => {
  try {
    for (
      const [style, code] of [
        ["storybok", "TAE4003"],
        [{ blend: { diorama: 0, storybook: 0 } }, "TAE4005"],
      ] as const
    ) {
      const error = assertThrows(() => createGame({ headless: true, style: style as StyleSpec }));
      assert(isToyArtError(error) && error.code === code, `${JSON.stringify(style)} -> ${code}`);
    }
  } finally {
    restoreLogLevels();
  }
});
