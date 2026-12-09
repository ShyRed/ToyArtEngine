/**
 * The settings store (CORE-18, M05 contract §13.2, invariant I11): loading never bricks a Game
 * (empty, corrupt, newer, per-unit invalid, unknown keys, throwing storage), `.broken` keeps the
 * rejected text, a newer stored version is never overwritten, writes happen at most once per Frame,
 * another tab's change is re-applied, and `update`/`reset`/`setGame` validate (TAE9013) and refuse
 * input changes inside Ticks (TAE3017).
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import { captureLogs, isToyArtError } from "@toyart/core";
import { DEFAULT_SETTINGS } from "./settings_format.ts";
import { localSettingsStorage, memorySettingsStorage } from "./settings_storage.ts";
import { createSettingsStore } from "./settings_store.ts";
import { fakeTarget, recordingStorage, webStorage } from "./settings_test_kit.ts";

const KEY = "toyart.test.settings";

/** Runs `body` with captured logs and returns the codes logged. */
function codesDuring(body: () => void): string[] {
  const logs = captureLogs();
  try {
    body();
    return logs.records.map((record) => record.code ?? record.message);
  } finally {
    logs.dispose();
  }
}

/** A stored document text with `patch` over the defaults. */
function storedText(patch: Record<string, unknown>): string {
  return JSON.stringify({ ...DEFAULT_SETTINGS, ...patch });
}

Deno.test("empty storage: defaults, no warning, nothing written", () => {
  const storage = recordingStorage();
  const codes = codesDuring(() => {
    const store = createSettingsStore({ storage, key: KEY });
    assertEquals(store.value, DEFAULT_SETTINGS);
    assertEquals(store.key, KEY);
    store.flushToStorage();
  });
  assertEquals(codes, []);
  assertEquals(storage.writes, []);
});

Deno.test("corrupt and non-object text: defaults, TAE9014 parse, the text kept under .broken", () => {
  for (const text of ["{not json", "[1, 2]", '"text"']) {
    const storage = recordingStorage({ [KEY]: text });
    let value;
    const codes = codesDuring(() => {
      value = createSettingsStore({ storage, key: KEY }).value;
    });
    assertEquals(value, DEFAULT_SETTINGS);
    assertEquals(codes, ["TAE9014"]);
    assertEquals(storage.values.get(`${KEY}.broken`), text);
    assertEquals(storage.values.get(KEY), text, "the key itself is untouched until a save");
  }
});

Deno.test("a newer formatVersion: defaults for the session, never written, not persistent", () => {
  const newer = JSON.stringify({ ...DEFAULT_SETTINGS, formatVersion: 5, audio: { music: 0.5 } });
  const storage = recordingStorage({ [KEY]: newer });
  const logs = captureLogs();
  try {
    const store = createSettingsStore({ storage, key: KEY });
    assertEquals(store.value, DEFAULT_SETTINGS);
    assertEquals(store.persistent, false);
    assertEquals(logs.records.map((r) => r.code), ["TAE9014"]);
    assert(logs.records[0].message.includes("newer"));
    store.update({ theme: "storybook" });
    store.flushToStorage();
    assertEquals(store.value.theme, "storybook", "the session still works in memory");
  } finally {
    logs.dispose();
  }
  assertEquals(storage.values.get(KEY), newer, "the newer build finds its settings intact");
  assertEquals(storage.values.has(`${KEY}.broken`), false);
});

Deno.test("an invalid unit resets alone: hapticsIntensity 1.2 keeps every Binding override", () => {
  const text = storedText({
    locale: "de",
    input: {
      bindings: { jump: ["KeyK", "Gamepad.South"] },
      preset: "default",
      gamepadGlyphs: "numbered",
      hapticsIntensity: 1.2,
    },
    accessibility: { reduceMotion: "on", readableFont: true, cameraShake: 0.5 },
  });
  const storage = recordingStorage({ [KEY]: text });
  const logs = captureLogs();
  try {
    const store = createSettingsStore({ storage, key: KEY });
    assertEquals(store.value.input.bindings, { jump: ["KeyK", "Gamepad.South"] });
    assertEquals(store.value.input.hapticsIntensity, 1);
    assertEquals(store.value.input.gamepadGlyphs, "position", "the whole input-scalar unit resets");
    assertEquals(store.value.locale, "de");
    assertEquals(store.value.accessibility.cameraShake, 0.5);
    assertEquals(logs.records.length, 1);
    assertEquals(logs.records[0].code, "TAE9014");
    assert(logs.records[0].message.includes("invalid"), logs.records[0].message);
    assert(logs.records[0].message.includes("input.hapticsIntensity"), logs.records[0].message);
    assert(Object.isFrozen(store.value) && Object.isFrozen(store.value.input));
  } finally {
    logs.dispose();
  }
  assertEquals(storage.values.get(`${KEY}.broken`), text);
});

Deno.test("each unit is independent: a bad locale, quality, theme or game key resets only itself", () => {
  const cases: [Record<string, unknown>, (value: typeof DEFAULT_SETTINGS) => unknown, unknown][] = [
    [{ locale: "German" }, (v) => v.locale, undefined],
    [{ quality: "extreme" }, (v) => v.quality, undefined],
    [{ theme: "" }, (v) => v.theme, "style"],
    [{ game: { "Bad Key": "x", ok: "y" } }, (v) => v.game, {}],
    [
      { accessibility: { reduceMotion: "sometimes" } },
      (v) => v.accessibility.reduceMotion,
      "system",
    ],
  ];
  for (const [patch, read, expected] of cases) {
    const storage = recordingStorage({
      [KEY]: storedText({ ...patch, input: { ...DEFAULT_SETTINGS.input, preset: "kept" } }),
    });
    const codes = codesDuring(() => {
      const store = createSettingsStore({ storage, key: KEY });
      assertEquals(read(store.value), expected, JSON.stringify(patch));
      assertEquals(store.value.input.preset, "kept");
    });
    assertEquals(codes, ["TAE9014"]);
  }
});

Deno.test("missing nested keys take their defaults; unknown top-level keys are dropped with a warning", () => {
  const storage = recordingStorage({
    [KEY]: JSON.stringify({
      type: "settings",
      formatVersion: 1,
      input: { gamepadGlyphs: "numbered" },
      extra: true,
    }),
  });
  const logs = captureLogs();
  try {
    const store = createSettingsStore({ storage, key: KEY });
    assertEquals(store.value.input.gamepadGlyphs, "numbered");
    assertEquals(store.value.input.hapticsIntensity, 1);
    assertEquals("extra" in store.value, false);
    assertEquals(logs.records.map((r) => r.code), ["TAE9014"]);
  } finally {
    logs.dispose();
  }
});

Deno.test("throwing localStorage: memory fallback, TAE9015 once, the Game keeps running", () => {
  const codes = codesDuring(() => {
    const storage = localSettingsStorage(webStorage(true));
    const store = createSettingsStore({ storage, key: KEY });
    assertEquals(store.value, DEFAULT_SETTINGS);
    assertEquals(storage.persistent, false);
    assertEquals(store.persistent, false);
    store.update({ theme: "diorama" });
    store.flushToStorage();
    storage.remove(KEY);
    assertEquals(storage.get(KEY), null);
  });
  assertEquals(codes, ["TAE9015"]);
});

Deno.test("throwing setItem only: the read works, the write falls back to memory (TAE9015)", () => {
  const backing = webStorage();
  backing.setItem(KEY, storedText({ theme: "storybook" }));
  const throwing = Object.assign(Object.create(backing), {
    getItem: (key: string) => backing.getItem(key),
    setItem: () => {
      throw new DOMException("full", "QuotaExceededError");
    },
  }) as Storage;
  const storage = localSettingsStorage(throwing);
  const codes = codesDuring(() => {
    const store = createSettingsStore({ storage, key: KEY });
    assertEquals(store.value.theme, "storybook");
    store.update({ theme: "diorama" });
    store.flushToStorage();
    assertEquals(storage.get(KEY), formatDocument(store.value as never));
  });
  assertEquals(codes, ["TAE9015"]);
});

Deno.test("writes happen at most once per Frame and only after a change", () => {
  const storage = recordingStorage();
  const store = createSettingsStore({ storage, key: KEY });
  store.update({ theme: "diorama" });
  store.update({ accessibility: { cameraShake: 0.25 } });
  store.setGame("demo.tutorialSeen", "true");
  assertEquals(storage.writes, [], "nothing is written before the end of the Frame");
  store.flushToStorage();
  store.flushToStorage();
  assertEquals(storage.writes, [KEY]);
  assertEquals(storage.values.get(KEY), formatDocument(store.value as never));
  const reloaded = createSettingsStore({ storage, key: KEY });
  assertEquals(reloaded.value, store.value);
  store.update({ theme: "diorama" }); // unchanged: no write
  store.flushToStorage();
  assertEquals(storage.writes, [KEY]);
});

Deno.test("memory storage is written too, so two Games sharing it behave like a reload", () => {
  const storage = memorySettingsStorage();
  const first = createSettingsStore({ storage, key: KEY });
  first.update({ locale: "de" });
  first.flushToStorage();
  assertEquals(createSettingsStore({ storage, key: KEY }).value.locale, "de");
});

Deno.test("update merges objects key by key, replaces records, null removes locale and quality", () => {
  const store = createSettingsStore({ storage: recordingStorage(), key: KEY });
  const seen: number[] = [];
  const off = store.onChange(() => seen.push(store.version));
  store.update({ locale: "de", quality: "low", input: { hapticsIntensity: 0.5 } });
  assertEquals(store.value.input.gamepadGlyphs, "position");
  assertEquals(store.value.input.hapticsIntensity, 0.5);
  store.update({ input: { bindings: { jump: ["KeyK"] } } });
  store.update({ input: { bindings: { dash: ["KeyQ"] } } });
  assertEquals(store.value.input.bindings, { dash: ["KeyQ"] });
  store.update({ locale: null, quality: null });
  assertEquals("locale" in store.value || "quality" in store.value, false);
  assertEquals(seen, [1, 2, 3, 4]);
  off();
  store.update({ theme: "diorama" });
  assertEquals(seen.length, 4);
});

Deno.test("update validates: TAE9013 lists the problem and changes nothing", () => {
  const store = createSettingsStore({ storage: recordingStorage(), key: KEY });
  const error = assertThrows(() => store.update({ input: { hapticsIntensity: 2 } }));
  assert(isToyArtError(error) && error.code === "TAE9013");
  assertEquals(error.problems.map((problem) => problem.path), ["input.hapticsIntensity"]);
  assertEquals(store.value, DEFAULT_SETTINGS);
  assertEquals(store.version, 0);
  const badKey = assertThrows(() => store.setGame("Bad Key", "x"));
  assert(isToyArtError(badKey) && badKey.code === "TAE9013");
  assertThrows(() => store.update({ locale: "German" }));
});

Deno.test("a patch touching input inside a Tick throws TAE3017 before anything changes", () => {
  const fake = fakeTarget();
  const store = createSettingsStore({ storage: recordingStorage(), key: KEY });
  store.attach(fake.target);
  fake.inTick = true;
  const error = assertThrows(() => store.update({ theme: "diorama", input: { preset: "x" } }));
  assert(isToyArtError(error) && error.code === "TAE3017");
  assertThrows(() => store.reset("input"));
  assertEquals(store.value, DEFAULT_SETTINGS);
  store.update({ theme: "diorama" }); // no input: allowed inside Ticks
  store.reset("accessibility");
  assertEquals(store.value.theme, "diorama");
});

Deno.test("reset restores one section or everything; setGame sets and deletes", () => {
  const store = createSettingsStore({ storage: recordingStorage(), key: KEY });
  store.update({
    theme: "diorama",
    input: { gamepadGlyphs: "numbered" },
    accessibility: { readableFont: true },
  });
  store.setGame("demo.tutorialSeen", "true");
  store.reset("input");
  assertEquals(store.value.input, DEFAULT_SETTINGS.input);
  assertEquals(store.value.accessibility.readableFont, true);
  store.reset("accessibility");
  assertEquals(store.value.accessibility, DEFAULT_SETTINGS.accessibility);
  assertEquals(store.value.game, { "demo.tutorialSeen": "true" });
  store.setGame("demo.tutorialSeen", null);
  assertEquals(store.value.game, {});
  store.reset();
  assertEquals(store.value, DEFAULT_SETTINGS);
});

Deno.test("another tab's change is re-read and re-applied, and not written back", () => {
  const backing = webStorage();
  const storage = localSettingsStorage(backing);
  const store = createSettingsStore({ storage, key: KEY });
  const fake = fakeTarget();
  store.attach(fake.target);
  try {
    const text = storedText({ theme: "storybook", input: { ...DEFAULT_SETTINGS.input } });
    backing.setItem(KEY, text);
    const event = Object.assign(new Event("storage"), {
      key: KEY,
      newValue: text,
      storageArea: backing,
    });
    globalThis.dispatchEvent(event);
    assertEquals(store.value.theme, "storybook");
    assertEquals(fake.state.theme, "storybook");
    const other = Object.assign(new Event("storage"), { key: "other", newValue: "x" });
    globalThis.dispatchEvent(other);
    assertEquals(store.value.theme, "storybook");
    const before = backing.getItem(KEY);
    store.flushToStorage();
    assertEquals(backing.getItem(KEY), before, "a re-read value is not written again");
  } finally {
    store.dispose();
  }
  const after = Object.assign(new Event("storage"), {
    key: KEY,
    newValue: storedText({ theme: "diorama" }),
    storageArea: backing,
  });
  globalThis.dispatchEvent(after);
  assertEquals(store.value.theme, "storybook", "dispose removed the watch");
});

Deno.test("pagehide writes a pending change of a persistent storage", () => {
  const storage = recordingStorage();
  const store = createSettingsStore({ storage, key: KEY });
  try {
    store.update({ theme: "diorama" });
    globalThis.dispatchEvent(new Event("pagehide"));
    assertEquals(storage.writes, [KEY]);
  } finally {
    store.dispose();
  }
  store.update({ theme: "storybook" });
  globalThis.dispatchEvent(new Event("pagehide"));
  assertEquals(storage.writes, [KEY], "dispose removed the pagehide listener");
});

Deno.test("an update before attach is applied when the store attaches", () => {
  const store = createSettingsStore({ storage: recordingStorage(), key: KEY });
  store.update({ theme: "storybook", locale: "de" });
  const fake = fakeTarget();
  store.attach(fake.target);
  assertEquals(fake.state.theme, "storybook");
  assertEquals(fake.state.locale, "de");
  const before = fake.calls.length;
  store.attach(fake.target); // the same target again: no-op
  assertEquals(fake.calls.length, before);
  store.dispose();
});

Deno.test("a partial input.touchLayout patch merges field by field (M18 §3)", () => {
  const store = createSettingsStore({ storage: memorySettingsStorage(), key: KEY });
  store.update({ input: { touchLayout: { opacity: 0.5 } } });
  store.update({ input: { touchLayout: { mirrored: true } } });
  assertEquals(store.value.input.touchLayout, {
    ...DEFAULT_SETTINGS.input.touchLayout,
    opacity: 0.5,
    mirrored: true,
  });
  assertEquals(store.value.input.bindings, DEFAULT_SETTINGS.input.bindings);
});
