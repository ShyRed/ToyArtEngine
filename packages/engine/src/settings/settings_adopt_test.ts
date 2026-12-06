import { assert, assertEquals } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import { captureLogs } from "@toyart/core";
import { readAccountSettings } from "./settings_adopt.ts";
import { DEFAULT_SETTINGS, type SettingsDocument } from "./settings_format.ts";
import { createSettingsStore, memorySettingsStorage } from "./settings_store.ts";

/** A local document with non-default values in every unit the tests touch. */
const LOCAL: Readonly<SettingsDocument> = {
  ...DEFAULT_SETTINGS,
  locale: "de",
  theme: "highContrast",
  accessibility: { ...DEFAULT_SETTINGS.accessibility, readableFont: true, cameraShake: 0.25 },
} as SettingsDocument;

Deno.test("readAccountSettings adopts valid units and keeps local values for invalid ones", () => {
  const text = JSON.stringify({
    type: "settings",
    formatVersion: 1,
    theme: "style",
    locale: 42, // invalid: keeps the local "de"
    accessibility: { reduceMotion: "system", readableFont: false, cameraShake: 7 }, // invalid unit
  });
  const read = readAccountSettings(text, LOCAL);
  assert("document" in read, JSON.stringify(read));
  assertEquals(read.document.theme, "style", "a valid unit is adopted");
  assertEquals(read.document.locale, "de");
  assertEquals(read.document.accessibility, LOCAL.accessibility);
});

Deno.test("readAccountSettings rejects unparsable, newer and wholly invalid text", () => {
  for (
    const [text, reason] of [
      ["{not json", "it is not a JSON object"],
      ["[1]", "it is not a JSON object"],
      ['{"type":"settings","formatVersion":4}', "its formatVersion is newer than this build"],
      ['{"type":"level","formatVersion":1}', "no unit is valid"],
    ]
  ) {
    const read = readAccountSettings(text, LOCAL);
    assert("reason" in read, text);
    assertEquals(read.reason, reason, text);
  }
});

Deno.test("adopt applies, notifies and marks for write-back; unusable text logs TAE8004", () => {
  const storage = memorySettingsStorage();
  const store = createSettingsStore({ storage, key: "toyart.test.settings" });
  let changes = 0;
  store.onChange(() => changes++);
  const adopted = formatDocument({
    ...DEFAULT_SETTINGS,
    accessibility: { ...DEFAULT_SETTINGS.accessibility, readableFont: true },
  } as never);
  assert(store.adopt(adopted, "account"));
  assertEquals(store.value.accessibility.readableFont, true);
  assertEquals(changes, 1);
  store.flushToStorage();
  assertEquals(storage.get("toyart.test.settings"), adopted, "written back locally");

  const logs = captureLogs();
  try {
    assertEquals(store.adopt('{"type":"settings","formatVersion":9}', "account"), false);
    assertEquals(store.value.accessibility.readableFont, true, "nothing changed");
    assertEquals(changes, 1);
    assertEquals(logs.records.map((record) => [record.level, record.code]), [["warn", "TAE8004"]]);
  } finally {
    logs.dispose();
    store.dispose();
  }
});
