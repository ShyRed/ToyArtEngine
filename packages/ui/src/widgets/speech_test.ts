/**
 * Speech bubbles (UI-06, M05 contract §7.3): the typewriter reveals grapheme clusters by real
 * time (`game.advance`, never under `step`), writes the prefix at most once per flush, the bubble
 * is `aria-hidden` and announced once in full, `holdSeconds` closes it, `skip`/`dismiss`, reduced
 * motion shows everything at once, a despawned Entity closes it, and TAE9405.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import type { FakeUiElement, FakeUiText } from "../testing/fake_dom.ts";
import { advanceFrames, uiModulesLoaded } from "../testing/ui_test_kit.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { createScreenTestUi } from "../screens/screen_test_support.ts";

/** Loads the bubble code first (M22 §2.3: it loads with the first `ui.speech`). */
async function loadSpeech(test: ReturnType<typeof createScreenTestUi>): Promise<void> {
  test.ui.speech(test.game.world.spawn({ transform: {} }), { text: "." }).dismiss();
  await uiModulesLoaded(test.ui);
}

/** The bubble element and its text node. */
function bubbleOf(test: ReturnType<typeof createScreenTestUi>) {
  const element = test.document.querySelectorAll(".toy-bubble")[0] as FakeUiElement | undefined;
  return { element, text: element?.childNodes[0] as FakeUiText | undefined };
}

Deno.test("the typewriter reveals by real time, one write per flush, and closes after holdSeconds", async () => {
  const test = createScreenTestUi();
  try {
    await loadSpeech(test);
    const { game, ui } = test;
    const toy = game.world.spawn({ transform: {} });
    const handle = ui.speech(toy, { text: "Hi toy!", charactersPerSecond: 10, holdSeconds: 1 });
    const { element, text } = bubbleOf(test);
    assert(element !== undefined && text !== undefined);
    assertEquals(element.getAttribute("aria-hidden"), "true");
    assert(element.classList.contains("toy-bubble"));
    game.step(5);
    assertEquals(text.data, "", "step Frames have no real time");
    const shown: string[] = [];
    for (let frame = 0; frame < 8; frame++) {
      game.advance(0.1);
      shown.push(text.data);
    }
    assertEquals(shown, ["H", "Hi", "Hi ", "Hi t", "Hi to", "Hi toy", "Hi toy!", "Hi toy!"]);
    assertEquals(text.writes, 7, "one write per changed flush");
    assert(handle.revealed);
    advanceFrames(game, 10, 0.1);
    assertEquals(bubbleOf(test).element, undefined, "closed after holdSeconds");
    await handle.closed;
  } finally {
    test.game.stop();
  }
});

Deno.test("graphemes, not code units: an emoji with a modifier is one step", async () => {
  const test = createScreenTestUi();
  try {
    await loadSpeech(test);
    const toy = test.game.world.spawn({ transform: {} });
    test.ui.speech(toy, { text: "a👋🏽b", charactersPerSecond: 10 });
    test.game.advance(0.2);
    assertEquals(bubbleOf(test).text!.data, "a👋🏽");
  } finally {
    test.game.stop();
  }
});

Deno.test("the full text is announced once when the bubble opens", async () => {
  const test = createScreenTestUi();
  try {
    await loadSpeech(test);
    const toy = test.game.world.spawn({ transform: {} });
    test.ui.speech(toy, { key: "speech.hello", args: { name: "Bolt" } });
    test.game.advance(0.01);
    const polite = test.document.querySelectorAll('[data-toy-announce="polite"]')[0];
    assertEquals(polite.textContent, "Hello Bolt!");
    const writes = polite.writes.text;
    advanceFrames(test.game, 10, 0.05);
    assertEquals(polite.writes.text, writes, "not per character");
  } finally {
    test.game.stop();
  }
});

Deno.test("skip shows the rest at once; dismiss and holdSeconds: null", async () => {
  const test = createScreenTestUi();
  try {
    await loadSpeech(test);
    const toy = test.game.world.spawn({ transform: {} });
    const handle = test.ui.speech(toy, { text: "A long line", holdSeconds: null });
    handle.skip();
    test.game.advance(0.01);
    assertEquals(bubbleOf(test).text!.data, "A long line");
    advanceFrames(test.game, 60, 0.1);
    assert(bubbleOf(test).element !== undefined, "null keeps it until dismissed");
    handle.dismiss();
    test.game.advance(0.01);
    assertEquals(bubbleOf(test).element, undefined);
    await handle.closed;
  } finally {
    test.game.stop();
  }
});

Deno.test("reduced motion shows everything at once; a despawned Entity closes its bubble", async () => {
  const test = createScreenTestUi();
  try {
    await loadSpeech(test);
    uiRuntimeInternal(test.ui).setReduceMotion(true);
    const toy = test.game.world.spawn({ transform: {} });
    const handle = test.ui.speech(toy, { text: "Quick", charactersPerSecond: 1 });
    test.game.step(1);
    assertEquals(bubbleOf(test).text!.data, "Quick");
    test.game.world.despawn(toy);
    test.game.step(1);
    assertEquals(bubbleOf(test).element, undefined);
    await handle.closed;
  } finally {
    test.game.stop();
  }
});

Deno.test("TAE9405: text and key both or neither, a negative speed", () => {
  const test = createScreenTestUi();
  try {
    const toy = test.game.world.spawn({ transform: {} });
    for (
      const options of [{ text: "a", key: "speech.hello" }, {}, {
        text: "a",
        charactersPerSecond: -1,
      }]
    ) {
      assertThrows(() => test.ui.speech(toy, options), Error, "TAE9405");
    }
  } finally {
    test.game.stop();
  }
});

Deno.test("the unrevealed rest is laid out but invisible, so the bubble's size is final from the start", async () => {
  const test = createScreenTestUi();
  try {
    await loadSpeech(test);
    const toy = test.game.world.spawn({ transform: {} });
    test.ui.speech(toy, { text: "Hello there", charactersPerSecond: 10 });
    const { element, text } = bubbleOf(test);
    const rest = element!.childNodes[1] as FakeUiElement;
    assertEquals(element!.textContent, "Hello there", "the whole text is in the bubble at once");
    assertEquals(rest.style.getPropertyValue("visibility"), "hidden");
    test.game.advance(0.3);
    assertEquals(text!.data, "Hel");
    assertEquals(rest.textContent, "lo there");
  } finally {
    test.game.stop();
  }
});
