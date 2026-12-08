/**
 * Settings v3 (M16 contract §17.4): `graphics.resolutionScale` reaches `renderer.resolutionScale`
 * at attach and on change, only when it changed, never without a renderer; a partial `graphics`
 * patch merges; a stored value between steps resets only the graphics unit; and an Account copy
 * reads the new unit like the others (an invalid value keeps the local one).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { readAccountSettings } from "./settings_adopt.ts";
import { DEFAULT_SETTINGS, type SettingsDocument } from "./settings_format.ts";
import { readSettingsText } from "./settings_read.ts";
import { createSettingsStore } from "./settings_store.ts";
import { fakeTarget, recordingStorage } from "./settings_test_kit.ts";

const KEY = "toyart.test.settings";

/** A stored document: the defaults with `graphics` fields replaced (v4 fields kept). */
const storedWith = (graphics: Record<string, unknown>) =>
  JSON.stringify({ ...DEFAULT_SETTINGS, graphics: { ...DEFAULT_SETTINGS.graphics, ...graphics } });

Deno.test("the stored resolution scale is applied at attach and each change once", () => {
  const storage = recordingStorage({ [KEY]: storedWith({ resolutionScale: 0.75 }) });
  const store = createSettingsStore({ storage, key: KEY });
  const fake = fakeTarget();
  try {
    store.attach(fake.target);
    assertEquals(fake.state.resolutionScale, 0.75);
    store.update({ graphics: { resolutionScale: 0.5 } });
    assertEquals(fake.state.resolutionScale, 0.5);
    store.update({ theme: "storybook" });
    assertEquals(
      fake.calls.filter((call) => call.startsWith("resolutionScale")),
      ["resolutionScale:0.75", "resolutionScale:0.5"],
      "an unrelated change does not touch the renderer",
    );
    store.flushToStorage();
    assertEquals(JSON.parse(storage.values.get(KEY)!).graphics, {
      ...DEFAULT_SETTINGS.graphics,
      resolutionScale: 0.5,
    });
  } finally {
    store.dispose();
  }
});

Deno.test("a Game without a renderer stores the scale and applies nothing", () => {
  const store = createSettingsStore({ storage: recordingStorage(), key: KEY });
  const fake = fakeTarget({ renderer: false });
  try {
    store.attach(fake.target);
    store.update({ graphics: { resolutionScale: 0.6 } });
    assertEquals(store.value.graphics.resolutionScale, 0.6);
    assertEquals(fake.state.resolutionScale, 1);
  } finally {
    store.dispose();
  }
});

Deno.test("an off-step update is TAE9013 and changes nothing", () => {
  const store = createSettingsStore({ storage: recordingStorage(), key: KEY });
  const logs = captureLogs();
  try {
    let code: string | undefined;
    try {
      store.update({ graphics: { resolutionScale: 0.53 } });
    } catch (error) {
      code = (error as { code?: string }).code;
    }
    assertEquals(code, "TAE9013");
    assertEquals(store.value.graphics.resolutionScale, 1);
  } finally {
    logs.dispose();
    store.dispose();
  }
});

Deno.test("a stored off-step scale resets only the graphics unit", () => {
  const result = readSettingsText(
    JSON.stringify({
      ...DEFAULT_SETTINGS,
      theme: "storybook",
      graphics: { resolutionScale: 0.51 },
    }),
  );
  assertEquals(result.rejected, "invalid");
  assertEquals(result.resetUnits, ["graphics"]);
  assertEquals(result.document.graphics, DEFAULT_SETTINGS.graphics);
  assertEquals(result.document.theme, "storybook");
});

Deno.test("an Account copy adopts a valid scale and keeps the local one for an invalid scale", () => {
  const local = {
    ...DEFAULT_SETTINGS,
    graphics: { ...DEFAULT_SETTINGS.graphics, resolutionScale: 0.8 },
  } as SettingsDocument;
  const valid = readAccountSettings(storedWith({ resolutionScale: 0.55 }), local);
  assert("document" in valid);
  assertEquals(valid.document.graphics.resolutionScale, 0.55);
  const invalid = readAccountSettings(
    JSON.stringify({
      ...DEFAULT_SETTINGS,
      theme: "storybook",
      graphics: { ...DEFAULT_SETTINGS.graphics, resolutionScale: 2 },
    }),
    local,
  );
  assert("document" in invalid);
  assertEquals(invalid.document.graphics.resolutionScale, 0.8, "the local value stays");
  assertEquals(invalid.document.theme, "storybook", "the other units are adopted");
});

Deno.test("attaching a target with another renderer applies to it; the same target is a no-op", () => {
  const store = createSettingsStore({ storage: recordingStorage(), key: KEY });
  try {
    const first = fakeTarget();
    store.attach(first.target);
    store.update({ graphics: { resolutionScale: 0.65 } });
    const second = fakeTarget();
    const target = { ...first.target, renderer: second.target.renderer };
    store.attach(target);
    assertEquals(second.state.resolutionScale, 0.65, "applied in full to the new target");
    const calls = second.calls.length;
    store.attach(target);
    assertEquals(second.calls.length, calls, "the same members again: nothing applied");
  } finally {
    store.dispose();
  }
});
