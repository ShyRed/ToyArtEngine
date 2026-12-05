/**
 * Subtitles (AUD-13, A11Y-05; M14 contract §14.2) through `ui.subtitles`: lazy loading on the first
 * line, at most three lines (oldest leaves first), the `max(durationS, 1.5) + 0.5` s rule and the
 * 8 s loop cap, `end`, speech and sound formatting, the kind switches, sizes and the plate
 * opacity, polite announcements, locale re-render, pooled line elements and TAE9405.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import type { FakeUiDocument, FakeUiElement } from "../testing/fake_dom.ts";
import { advanceFrames, createTestUi, type TestUi } from "../testing/ui_test_kit.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { MAX_SUBTITLE_LINES, subtitleLineSeconds } from "./subtitles.ts";

/** A Game with caption String Tables in English and German. */
async function captionUi(): Promise<TestUi & { readonly document: FakeUiDocument }> {
  const test = createTestUi();
  await test.game.start();
  const strings = (locale: string, entries: Record<string, string>) =>
    test.ui.localization.addTable({
      type: "stringTable",
      formatVersion: 1,
      id: `data.strings-captions-${locale}`,
      locale,
      strings: entries,
    });
  strings("en", { "line.hello": "Hello there", "who.bear": "Bear", "sound.door": "door creaks" });
  strings("de", { "line.hello": "Hallo du", "who.bear": "Bär", "sound.door": "Tür knarrt" });
  return test as TestUi & { readonly document: FakeUiDocument };
}

/** Shows `count` lines and waits for the widget module. */
async function ready(test: TestUi): Promise<void> {
  await uiRuntimeInternal(test.ui).captionWidgetsLoaded();
  test.game.advance(0.01);
}

const lines = (document: FakeUiDocument) =>
  document.querySelectorAll(".toy-subtitles__line").filter((line) => !line.hasAttribute("hidden"));
const texts = (document: FakeUiDocument) => lines(document).map((line) => line.textContent);

Deno.test("the first line loads the widget and mounts it in the bottom slot", async () => {
  const test = await captionUi();
  try {
    const { ui, document } = test;
    assertEquals(document.querySelectorAll(".toy-subtitles").length, 0, "nothing before use");
    ui.subtitles.show({ id: 1, kind: "speech", text: "line.hello", durationS: 2 });
    await ready(test);
    const root = (ui.slot("bottom") as FakeUiElement).children[0];
    assert(root.classList.contains("toy-subtitles"));
    assert(root.classList.contains("toy-subtitles--medium"));
    assertEquals(root.getAttribute("aria-hidden"), "true");
    assertEquals(root.style.getPropertyValue("--toy-subtitle-bg-opacity"), "0.6");
    assertEquals(texts(document), ["Hello there"]);
    assertEquals(ui.subtitles.visibleLines, 1);
  } finally {
    test.game.stop();
  }
});

Deno.test("speech reads Speaker: text with a bold speaker; sounds read [text] in italics", async () => {
  const test = await captionUi();
  try {
    const { ui, document } = test;
    ui.subtitles.configure({ sounds: true });
    ui.subtitles.show({
      id: 1,
      kind: "speech",
      text: "line.hello",
      speaker: "who.bear",
      durationS: 3,
    });
    ui.subtitles.show({ id: 2, kind: "sound", text: "sound.door", durationS: 1 });
    await ready(test);
    const [speech, sound] = lines(document);
    assertEquals(speech.querySelector(".toy-subtitles__speaker")!.textContent, "Bear:");
    assertEquals(speech.querySelector("strong")!.textContent, "Bear:");
    assertEquals(speech.querySelector(".toy-subtitles__text")!.textContent, "Hello there");
    assertEquals(sound.textContent, "[door creaks]");
    assert(sound.classList.contains("toy-subtitles__line--sound"));
    assert(sound.querySelector(".toy-subtitles__speaker")!.hasAttribute("hidden"));
  } finally {
    test.game.stop();
  }
});

Deno.test("each new line is announced politely once", async () => {
  const test = await captionUi();
  try {
    const { ui, game, document } = test;
    const polite = document.querySelectorAll('[data-toy-announce="polite"]')[0];
    ui.subtitles.show({
      id: 1,
      kind: "speech",
      text: "line.hello",
      speaker: "who.bear",
      durationS: 2,
    });
    await ready(test);
    assertEquals(polite.textContent, "Bear: Hello there");
    const writes = polite.writes.text;
    advanceFrames(game, 5, 0.1);
    assertEquals(polite.writes.text, writes, "no second announcement");
  } finally {
    test.game.stop();
  }
});

Deno.test("a line stays max(durationS, 1.5) + 0.5 s; loops at most 8 s unless ended", async () => {
  assertEquals(subtitleLineSeconds(0.2), 2);
  assertEquals(subtitleLineSeconds(4), 4.5);
  assertEquals(subtitleLineSeconds(Infinity), 8);
  const test = await captionUi();
  try {
    const { ui, game } = test;
    ui.subtitles.show({ id: 1, kind: "speech", text: "line.hello", durationS: 0.2 });
    ui.subtitles.show({ id: 2, kind: "speech", text: "line.hello", durationS: Infinity });
    await ready(test);
    advanceFrames(game, 18, 0.1);
    assertEquals(ui.subtitles.visibleLines, 2, "still readable at 1.8 s");
    advanceFrames(game, 3, 0.1);
    assertEquals(ui.subtitles.visibleLines, 1, "gone after 2 s");
    advanceFrames(game, 60, 0.1);
    assertEquals(ui.subtitles.visibleLines, 0, "the loop's line is capped at 8 s");
    ui.subtitles.show({ id: 3, kind: "speech", text: "line.hello", durationS: Infinity });
    game.advance(0.1);
    ui.subtitles.end(3);
    game.advance(0.01);
    assertEquals(ui.subtitles.visibleLines, 0, "end removes the line now");
  } finally {
    test.game.stop();
  }
});

Deno.test("at most three lines: the oldest leaves first; the same id replaces its line", async () => {
  const test = await captionUi();
  try {
    const { ui, game, document } = test;
    ui.subtitles.configure({ sounds: true });
    ui.subtitles.show({ id: 1, kind: "sound", text: "sound.door", durationS: 5 });
    ui.subtitles.show({ id: 2, kind: "speech", text: "line.hello", durationS: 5 });
    ui.subtitles.show({
      id: 3,
      kind: "speech",
      text: "line.hello",
      speaker: "who.bear",
      durationS: 5,
    });
    await ready(test);
    ui.subtitles.show({ id: 4, kind: "sound", text: "sound.door", durationS: 5 });
    game.advance(0.01);
    assertEquals(MAX_SUBTITLE_LINES, 3);
    assertEquals(texts(document), ["Hello there", "Bear:Hello there", "[door creaks]"]);
    ui.subtitles.show({ id: 2, kind: "sound", text: "sound.door", durationS: 5 });
    game.advance(0.01);
    assertEquals(texts(document), ["Bear:Hello there", "[door creaks]", "[door creaks]"]);
    assertEquals(document.querySelectorAll(".toy-subtitles__line").length, 3, "pooled elements");
  } finally {
    test.game.stop();
  }
});

Deno.test("speech and sounds switch independently; sound captions are off by default", async () => {
  const test = await captionUi();
  try {
    const { ui, game, document } = test;
    ui.subtitles.show({ id: 1, kind: "sound", text: "sound.door", durationS: 5 });
    assertEquals(ui.subtitles.visibleLines, 0, "ignored while sounds are off");
    ui.subtitles.show({ id: 2, kind: "speech", text: "line.hello", durationS: 5 });
    await ready(test);
    ui.subtitles.configure({ sounds: true });
    ui.subtitles.show({ id: 3, kind: "sound", text: "sound.door", durationS: 5 });
    game.advance(0.01);
    assertEquals(texts(document), ["Hello there", "[door creaks]"]);
    ui.subtitles.configure({ speech: false });
    game.advance(0.01);
    assertEquals(texts(document), ["[door creaks]"], "switching speech off removes its lines");
  } finally {
    test.game.stop();
  }
});

Deno.test("configure sets the size class and the plate opacity", async () => {
  const test = await captionUi();
  try {
    const { ui, game } = test;
    ui.subtitles.configure({ size: "large", background: 0.25 });
    ui.subtitles.show({ id: 1, kind: "speech", text: "line.hello", durationS: 5 });
    await ready(test);
    const root = (ui.slot("bottom") as FakeUiElement).children[0];
    assertEquals(root.getAttribute("class"), "toy-subtitles toy-subtitles--large");
    assertEquals(root.style.getPropertyValue("--toy-subtitle-bg-opacity"), "0.25");
    ui.subtitles.configure({ size: "small" });
    game.advance(0.01);
    assertEquals(root.getAttribute("class"), "toy-subtitles toy-subtitles--small");
  } finally {
    test.game.stop();
  }
});

Deno.test("a locale change re-renders the visible lines", async () => {
  const test = await captionUi();
  try {
    const { ui, game, document } = test;
    ui.subtitles.show({
      id: 1,
      kind: "speech",
      text: "line.hello",
      speaker: "who.bear",
      durationS: 5,
    });
    await ready(test);
    ui.localization.setLocale("de");
    game.advance(0.01);
    assertEquals(texts(document), ["Bär:Hallo du"]);
  } finally {
    test.game.stop();
  }
});

Deno.test("no DOM writes while nothing changes", async () => {
  const test = await captionUi();
  try {
    const { ui, game, document } = test;
    ui.subtitles.show({ id: 1, kind: "speech", text: "line.hello", durationS: 5 });
    await ready(test);
    const [line] = lines(document);
    const before = { ...line.writes };
    advanceFrames(game, 10, 0.1);
    assertEquals(line.writes, before);
  } finally {
    test.game.stop();
  }
});

Deno.test("headless without a document: lines and timers still run", async () => {
  const test = createTestUi({ document: null });
  try {
    const { ui, game } = test;
    ui.subtitles.show({ id: 1, kind: "speech", text: "line.hello", durationS: 1 });
    await uiRuntimeInternal(ui).captionWidgetsLoaded();
    game.advance(0.01);
    assertEquals(ui.subtitles.visibleLines, 1);
    advanceFrames(game, 25, 0.1);
    assertEquals(ui.subtitles.visibleLines, 0);
  } finally {
    test.game.stop();
  }
});

Deno.test("bad lines and options throw TAE9405 at the call, before the widget loads", async () => {
  const test = await captionUi();
  try {
    const { ui } = test;
    const bad: (() => void)[] = [
      () => ui.subtitles.show({ id: 1, kind: "shout" as never, text: "line.hello", durationS: 1 }),
      () => ui.subtitles.show({ id: 1, kind: "speech", text: "", durationS: 1 }),
      () => ui.subtitles.show({ id: 1, kind: "speech", text: "line.hello", durationS: -1 }),
      () => ui.subtitles.configure({ background: 2 }),
      () => ui.subtitles.configure({ size: "huge" as never }),
    ];
    for (const call of bad) {
      const error = assertThrows(call);
      assertEquals(isToyArtError(error) && error.code, "TAE9405");
    }
  } finally {
    test.game.stop();
  }
});
