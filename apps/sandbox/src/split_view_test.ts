/**
 * The split view's pure parts (M03 contract §13.2, §16.2): three panes of `referenceDiorama`
 * (Diorama, Storybook, 50/50 blend), no camera override in any pane, pane 3 alone keeps the page's
 * automation/debug/URL defaults, panes 1 and 2 get the page's renderer and quality explicitly and
 * keep their Local Settings in memory (M05 §16.6).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { pageOptionsFrom, PANE_QUALITY, splitViewPanes } from "./split_view.ts";
import { readoutText, sliderBlend } from "./style_controls.ts";

Deno.test("three panes of referenceDiorama: Diorama, Storybook and a 50/50 blend", () => {
  const panes = splitViewPanes({});
  assertEquals(panes.map((pane) => pane.level), [
    "referenceDiorama",
    "referenceDiorama",
    "referenceDiorama",
  ]);
  assertEquals(panes.map((pane) => pane.style), [
    "diorama",
    "storybook",
    { blend: { diorama: 0.5, storybook: 0.5 } },
  ]);
});

Deno.test("no pane overrides the camera or the perspective", () => {
  for (const pane of splitViewPanes({ renderer: "webgl2", quality: "high" })) {
    for (const key of Object.keys(pane)) {
      assertEquals(["camera", "perspective", "styleOverrides"].includes(key), false, key);
    }
  }
});

Deno.test("pane 3 owns the page-level services; panes 1 and 2 are quiet and follow the page backend", () => {
  const [one, two, three] = splitViewPanes({ renderer: "webgl2", quality: "low" });
  for (const pane of [one, two]) {
    assertEquals(
      [pane.automation, pane.debug, pane.urlOptions, pane.renderer, pane.quality, pane.settings],
      [false, false, false, "webgl2", "low", { storage: "memory" }],
    );
  }
  assertEquals(
    [
      three.automation,
      three.debug,
      three.urlOptions,
      three.renderer,
      three.quality,
      three.settings,
    ],
    [undefined, undefined, undefined, undefined, "high", undefined],
  );
});

Deno.test("without ?quality every pane uses the fixed pane Quality Preset (no step-down monitor)", () => {
  for (const pane of splitViewPanes({})) assertEquals(pane.quality, PANE_QUALITY);
});

Deno.test("page options read only valid ?renderer and ?quality values", () => {
  assertEquals(pageOptionsFrom(new URLSearchParams("renderer=webgl2&quality=medium")), {
    renderer: "webgl2",
    quality: "medium",
  });
  assertEquals(pageOptionsFrom(new URLSearchParams("renderer=vulkan&quality=extreme")), {});
});

Deno.test("the slider maps 0..1 to a Diorama-Storybook blend, clamped", () => {
  assertEquals(sliderBlend(0), { blend: { diorama: 1, storybook: 0 } });
  assertEquals(sliderBlend(0.25), { blend: { diorama: 0.75, storybook: 0.25 } });
  assertEquals(sliderBlend(7), { blend: { diorama: 0, storybook: 1 } });
});

Deno.test("the readout names programs, node builds and the builds since the last change", () => {
  assertEquals(
    readoutText("Blend", { programs: 38, nodeBuilds: 120 }, 0),
    "Blend: 38 programs · 120 node builds · Δ 0 since the last style change",
  );
});
