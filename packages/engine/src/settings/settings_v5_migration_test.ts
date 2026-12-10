/**
 * Settings v5 (M22 contract §13.6): the menu repeat delay and interval with their defaults, the v4
 * fixture migrating to the v5 fixture with every v4 value kept, the pure `settingsV4ToV5` step,
 * and the ranges of both fields.
 *
 * Needs --allow-read (the fixtures).
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { loadDocument } from "@toyart/assets";
import { isToyArtError } from "@toyart/core";
import { DEFAULT_SETTINGS, settingsFormat } from "./settings_format.ts";
import { SETTINGS_MIGRATIONS, settingsV4ToV5 } from "./settings_migrations.ts";

const load = (raw: unknown) => loadDocument(settingsFormat, raw, { registry: null });

async function fixture(name: string): Promise<Record<string, unknown>> {
  return JSON.parse(await Deno.readTextFile(new URL(`./testdata/${name}`, import.meta.url)));
}

Deno.test("v5 defaults: the menu repeat delay and interval of the ui navigation", () => {
  assertEquals(DEFAULT_SETTINGS.formatVersion, 5);
  assertEquals(settingsFormat.formatVersion, 5);
  const { menuRepeatDelayS, menuRepeatIntervalS } = DEFAULT_SETTINGS.accessibility;
  assertEquals([menuRepeatDelayS, menuRepeatIntervalS], [0.4, 0.12]);
  assertEquals(SETTINGS_MIGRATIONS.at(-1)?.from, 4);
});

Deno.test("the v4 fixture migrates to the v5 fixture, every v4 value kept", async () => {
  const v4 = await fixture("settings.v4.settings.json");
  const v5 = await fixture("settings.v5.settings.json");
  assertEquals([v4.formatVersion, v5.formatVersion], [4, 5]);
  const loaded = load(v4);
  assertEquals(loaded as unknown, v5);
  assertEquals(load(v5) as unknown, v5, "the v5 fixture loads unchanged");
  assertEquals(loaded.accessibility.cameraShake, 0.5);
  assertEquals(loaded.graphics.resolutionScale, 0.75);
});

Deno.test("settingsV4ToV5 writes literal defaults, keeps present values, leaves non-objects", () => {
  assertEquals(settingsV4ToV5({ theme: "style" }), {
    theme: "style",
    accessibility: { menuRepeatDelayS: 0.4, menuRepeatIntervalS: 0.12 },
  });
  const kept = settingsV4ToV5({ accessibility: { menuRepeatDelayS: 0.8, textScale: 2 } });
  assertEquals(kept.accessibility, {
    menuRepeatDelayS: 0.8,
    menuRepeatIntervalS: 0.12,
    textScale: 2,
  });
  assertEquals(settingsV4ToV5({ accessibility: "x" }).accessibility, "x");
});

Deno.test("menu repeat values outside their ranges are problems; the ends load", () => {
  const accessibility = DEFAULT_SETTINGS.accessibility;
  for (
    const patch of [{ menuRepeatDelayS: 0.2 }, { menuRepeatDelayS: 1.5 }, {
      menuRepeatIntervalS: 0.05,
    }, { menuRepeatIntervalS: 0.31 }]
  ) {
    const error = assertThrows(() =>
      load({ ...DEFAULT_SETTINGS, accessibility: { ...accessibility, ...patch } })
    );
    assertEquals(isToyArtError(error) && error.code, "TAE7201", JSON.stringify(patch));
  }
  for (
    const patch of [{ menuRepeatDelayS: 0.25, menuRepeatIntervalS: 0.06 }, {
      menuRepeatDelayS: 1,
      menuRepeatIntervalS: 0.3,
    }]
  ) {
    const loaded = load({ ...DEFAULT_SETTINGS, accessibility: { ...accessibility, ...patch } });
    assertEquals(loaded.accessibility.menuRepeatDelayS, patch.menuRepeatDelayS);
  }
});
