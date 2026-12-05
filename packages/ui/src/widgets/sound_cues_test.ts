/**
 * Sound Cue Indicators (A11Y-10; M14 contract §14.3) through `ui.soundCues`: lazy loading, the
 * ring in the `hud` layer, positions on the ellipse inset 8 %, rotation, labels, at most 8, the
 * fade after `max(durationS, 1)` s and on `end`, `setEnabled`, no DOM writes while a cue keeps its
 * direction, and TAE9405.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import type { FakeUiDocument, FakeUiElement } from "../testing/fake_dom.ts";
import { advanceFrames, createTestUi, type TestUi } from "../testing/ui_test_kit.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { cueDegree, MAX_SOUND_CUES } from "./sound_cues.ts";

async function cueUi(): Promise<TestUi & { readonly document: FakeUiDocument }> {
  const test = createTestUi();
  await test.game.start();
  test.ui.localization.addTable({
    type: "stringTable",
    formatVersion: 1,
    id: "data.strings-cues-en",
    locale: "en",
    strings: { "sound.bell": "bell rings" },
  });
  return test as TestUi & { readonly document: FakeUiDocument };
}

async function ready(test: TestUi): Promise<void> {
  await uiRuntimeInternal(test.ui).captionWidgetsLoaded();
  test.game.advance(0.01);
}

const visible = (document: FakeUiDocument) =>
  document.querySelectorAll(".toy-sound-cue").filter((cue) => !cue.hasAttribute("hidden"));

Deno.test("yaws become whole degrees 0..359", () => {
  assertEquals(cueDegree(0), 0);
  assertEquals(cueDegree(Math.PI / 2), 90);
  assertEquals(cueDegree(-Math.PI / 2), 270);
  assertEquals(cueDegree(Math.PI), 180);
  assertEquals(cueDegree(4 * Math.PI + 0.001), 0);
});

Deno.test("a cue shows an arrow on the ring in the hud layer with its label", async () => {
  const test = await cueUi();
  try {
    const { ui, document } = test;
    assertEquals(document.querySelectorAll(".toy-sound-cues").length, 0, "nothing before use");
    ui.soundCues.show({ id: 7, yaw: Math.PI / 2, label: "sound.bell", durationS: 2 });
    await ready(test);
    const ring = (ui.layer("hud") as FakeUiElement).querySelector(".toy-sound-cues")!;
    assertEquals(ring.getAttribute("aria-hidden"), "true");
    const [cue] = visible(document);
    assertEquals(cue.style.getPropertyValue("--toy-cue-x"), "92.00%", "right edge minus 8 %");
    assertEquals(cue.style.getPropertyValue("--toy-cue-y"), "50.00%");
    assertEquals(cue.style.getPropertyValue("--toy-cue-angle"), "90deg");
    assertEquals(cue.getAttribute("data-toy-state"), "visible");
    assertEquals(cue.querySelector(".toy-sound-cue__label")!.textContent, "bell rings");
    assertEquals(document.querySelectorAll(".toy-sound-cue").length, MAX_SOUND_CUES, "pooled");
  } finally {
    test.game.stop();
  }
});

Deno.test("ahead is the top of the ellipse; behind is the bottom", async () => {
  const test = await cueUi();
  try {
    const { ui, game, document } = test;
    ui.soundCues.show({ id: 1, yaw: 0, durationS: 2 });
    await ready(test);
    const [cue] = visible(document);
    assertEquals(cue.style.getPropertyValue("--toy-cue-y"), "8.00%");
    ui.soundCues.update(1, Math.PI);
    game.advance(0.01);
    assertEquals(cue.style.getPropertyValue("--toy-cue-y"), "92.00%");
    assertEquals(cue.style.getPropertyValue("--toy-cue-angle"), "180deg");
    assert(cue.querySelector(".toy-sound-cue__label")!.hasAttribute("hidden"), "no label");
  } finally {
    test.game.stop();
  }
});

Deno.test("update writes nothing while the whole degree stays the same", async () => {
  const test = await cueUi();
  try {
    const { ui, game, document } = test;
    ui.soundCues.show({ id: 1, yaw: 0.5, durationS: 5 });
    await ready(test);
    const [cue] = visible(document);
    const before = cue.writes.style;
    for (let i = 0; i < 10; i++) {
      ui.soundCues.update(1, 0.5 + i * 0.0001);
      game.advance(1 / 60);
    }
    assertEquals(cue.writes.style, before);
  } finally {
    test.game.stop();
  }
});

Deno.test("a cue fades after max(durationS, 1) s, or on end, then its element is free again", async () => {
  const test = await cueUi();
  try {
    const { ui, game, document } = test;
    ui.soundCues.show({ id: 1, yaw: 0, durationS: 0.2 });
    await ready(test);
    advanceFrames(game, 54, 1 / 60);
    assertEquals(visible(document)[0].getAttribute("data-toy-state"), "visible", "at least 1 s");
    advanceFrames(game, 10, 1 / 60);
    assertEquals(visible(document)[0].getAttribute("data-toy-state"), "leaving");
    advanceFrames(game, 30, 1 / 60);
    assertEquals(visible(document).length, 0);
    ui.soundCues.show({ id: 2, yaw: 0, durationS: Infinity });
    advanceFrames(game, 600, 1 / 60);
    assertEquals(visible(document).length, 1, "Infinity stays until end");
    ui.soundCues.end(2);
    game.advance(0.01);
    assertEquals(visible(document)[0].getAttribute("data-toy-state"), "leaving");
  } finally {
    test.game.stop();
  }
});

Deno.test("at most 8: a ninth replaces the cue closest to fading; the same id refreshes", async () => {
  const test = await cueUi();
  try {
    const { ui, game, document } = test;
    for (let id = 1; id <= MAX_SOUND_CUES; id++) {
      ui.soundCues.show({ id, yaw: id * 0.5, durationS: 10 + id });
    }
    await ready(test);
    ui.soundCues.show({ id: 3, yaw: 0, durationS: 30 });
    ui.soundCues.show({ id: 99, yaw: 0, durationS: 5 });
    game.advance(0.01);
    assertEquals(visible(document).length, MAX_SOUND_CUES);
    // Cue 1 had the least time left, so cue 99 took its element; cue 3 kept its element.
    assertEquals(visible(document)[0].style.getPropertyValue("--toy-cue-angle"), "0deg");
    assertEquals(visible(document)[2].style.getPropertyValue("--toy-cue-angle"), "0deg");
  } finally {
    test.game.stop();
  }
});

Deno.test("setEnabled(false) clears every cue and ignores show until enabled again", async () => {
  const test = await cueUi();
  try {
    const { ui, game, document } = test;
    ui.soundCues.show({ id: 1, yaw: 0, durationS: 5 });
    await ready(test);
    ui.soundCues.setEnabled(false);
    game.advance(0.01);
    assertEquals(visible(document).length, 0);
    ui.soundCues.show({ id: 2, yaw: 0, durationS: 5 });
    game.advance(0.01);
    assertEquals(visible(document).length, 0);
    ui.soundCues.setEnabled(true);
    ui.soundCues.show({ id: 3, yaw: 0, durationS: 5 });
    game.advance(0.01);
    assertEquals(visible(document).length, 1);
  } finally {
    test.game.stop();
  }
});

Deno.test("disabled before first use: show neither loads the widget nor queues", async () => {
  const test = await cueUi();
  try {
    const { ui, document } = test;
    ui.soundCues.setEnabled(false);
    ui.soundCues.show({ id: 1, yaw: 0, durationS: 5 });
    await ready(test);
    assertEquals(document.querySelectorAll(".toy-sound-cues").length, 0);
  } finally {
    test.game.stop();
  }
});

Deno.test("bad cues throw TAE9405", async () => {
  const test = await cueUi();
  try {
    for (
      const cue of [
        { id: 1, yaw: Number.NaN, durationS: 1 },
        { id: 1, yaw: 0, durationS: -1 },
        { id: Number.POSITIVE_INFINITY, yaw: 0, durationS: 1 },
      ]
    ) {
      const error = assertThrows(() => test.ui.soundCues.show(cue));
      assertEquals(isToyArtError(error) && error.code, "TAE9405");
    }
  } finally {
    test.game.stop();
  }
});
