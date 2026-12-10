/**
 * The committed QA-04 manifest (M03 contract §13.3, §16.0 QA-04 row, invariant U12): it parses,
 * its flags equal `SWIFTSHADER_FLAGS`, its Playwright version equals the root import map's, every
 * negative control names an existing `match` case, ids are unique kebab-case; broken manifests
 * throw with every problem listed.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { QUALITY_LEVELS } from "@toyart/render";
import { SWIFTSHADER_FLAGS } from "../../apps/sandbox/e2e/browser_flags.ts";
import {
  caseThresholds,
  DEFAULT_FROZEN_TIME_S,
  DEFAULT_UI_VIEWPORT,
  frozenTimeS,
  parseVisualManifest,
  seriesCases,
  uiCaseQuery,
  uiCaseViewport,
  VISUAL_QUALITY_LEVELS,
} from "./visual_manifest.ts";

const manifestUrl = new URL("../../apps/sandbox/baselines/manifest.json", import.meta.url);
const committed = JSON.parse(await Deno.readTextFile(manifestUrl));

Deno.test("the committed manifest parses", () => {
  const manifest = parseVisualManifest(committed);
  assertEquals(manifest.version, 2);
  assertEquals(manifest.capture, {
    width: 640,
    height: 360,
    ticks: 30,
    deviceScaleFactor: 1,
    frozenTimeS: 12.5,
  });
  assertEquals(Object.keys(manifest.programBudget), [...QUALITY_LEVELS]);
  assertEquals(manifest.backends.required, ["webgl2-swiftshader-linux"]);
});

Deno.test("the manifest's Chromium flags equal SWIFTSHADER_FLAGS", () => {
  assertEquals(parseVisualManifest(committed).browser.flags, SWIFTSHADER_FLAGS);
});

Deno.test("the manifest's Playwright version equals the root import map's", async () => {
  const root = JSON.parse(await Deno.readTextFile(new URL("../../deno.json", import.meta.url)));
  const specifier: string = root.imports.playwright;
  assertEquals(specifier, `npm:playwright@${parseVisualManifest(committed).browser.playwright}`);
});

Deno.test("the cases cover every reference Level × Quality Preset, the blend and three negative controls", () => {
  const manifest = parseVisualManifest(committed);
  const m03 = manifest.cases.filter((item) => item.level.startsWith("reference") && !item.ui);
  const matches = m03.filter((item) => (item.expect ?? "match") === "match");
  const controls = m03.filter((item) => item.expect === "differs");
  assertEquals(matches.length, 7);
  assertEquals(controls.length, 3);
  for (const level of ["referenceDiorama", "referenceStorybook"]) {
    for (const quality of ["low", "medium", "high"]) {
      assert(
        matches.some((item) => item.level === level && item.quality === quality && !item.style),
        `${level} at ${quality}`,
      );
    }
  }
  for (const control of controls) {
    assert(
      matches.some((item) => item.id === control.against),
      `${control.id} -> ${control.against}`,
    );
  }
});

Deno.test("case thresholds override the manifest's", () => {
  const manifest = parseVisualManifest(committed);
  const tuned = { ...manifest.cases[0], thresholds: { maxTileFraction: 0.04 } };
  assertEquals(caseThresholds(manifest, tuned).maxTileFraction, 0.04);
  assertEquals(caseThresholds(manifest, tuned).pixelDeltaE, manifest.thresholds.pixelDeltaE);
});

Deno.test("broken manifests throw with every problem listed", () => {
  const broken = structuredClone(committed);
  broken.version = 3;
  broken.capture.width = 0;
  broken.cases[1].id = "diorama-low"; // duplicate
  broken.cases[2].id = "Not Kebab";
  broken.cases[7].against = "nope";
  delete broken.cases[8].against;
  broken.cases[0].extra = true;
  const error = assertThrows(() => parseVisualManifest(broken), Error);
  for (
    const expected of [
      "version: must be 2",
      "capture.width: must be a positive integer",
      'duplicate id "diorama-low"',
      "cases[2].id: must be a kebab-case string",
      'names no case ("nope")',
      'cases[8].against: is required when expect is "differs"',
      "cases[0].extra: unknown key",
    ]
  ) {
    assert(error.message.includes(expected), `missing "${expected}" in:\n${error.message}`);
  }
});

Deno.test("a negative control must point at a match case", () => {
  const broken = structuredClone(committed);
  broken.cases[8].against = "negctl-outline-off";
  assertThrows(() => parseVisualManifest(broken), Error, 'must name a "match" case');
});

Deno.test("every negative control bounds its difference; bounds belong to negative controls only", () => {
  const manifest = parseVisualManifest(committed);
  for (const item of manifest.cases.filter((c) => c.expect === "differs")) {
    assert(item.differsAtMost?.diffFraction !== undefined, `${item.id}: differsAtMost`);
    assert((item.probesPass ?? []).includes("noPureBlack"), `${item.id}: probesPass`);
  }
  const broken = structuredClone(committed);
  broken.cases[0].differsAtMost = { diffFraction: 0.1 };
  broken.cases[8].differsAtMost = { diffFraction: -1, typo: 1 };
  broken.cases[8].probesPass = [];
  const error = assertThrows(() => parseVisualManifest(broken), Error);
  for (
    const text of [
      'cases[0].differsAtMost: is only allowed when expect is "differs"',
      "cases[8].differsAtMost.typo: unknown key",
      "cases[8].differsAtMost.diffFraction: must be a positive number",
      "cases[8].probesPass: must not be empty",
    ]
  ) {
    assert(error.message.includes(text), text);
  }
});

Deno.test("a version 1 manifest throws TAE9723 with the migration hint", () => {
  const v1 = { ...structuredClone(committed), version: 1 };
  const error = assertThrows(() => parseVisualManifest(v1));
  assertEquals((error as { code?: string }).code, "TAE9723");
});

Deno.test("v2 cases: ultra, frozen, waitFor, and thresholds only with a reason", () => {
  const manifest = structuredClone(committed);
  manifest.cases.push({
    id: "ultra-frozen",
    level: "referenceDiorama",
    quality: "ultra",
    frozen: true,
    waitFor: "generation",
    thresholds: { maxTileFraction: 0.08 },
    thresholdReason: "god rays dither on SwiftShader",
  });
  assertEquals(parseVisualManifest(manifest).cases.at(-1)?.quality, "ultra");
  const broken = structuredClone(committed);
  broken.cases[0].thresholds = { maxTileFraction: 0.08 };
  broken.cases[1].thresholdReason = "no thresholds";
  broken.cases[2].frozen = "yes";
  broken.cases[3].waitFor = "assets";
  delete broken.programBudget.ultra;
  const error = assertThrows(() => parseVisualManifest(broken), Error);
  for (
    const text of [
      "cases[0].thresholdReason: is required (a non-empty string) with thresholds",
      "cases[1].thresholdReason: is only allowed with thresholds",
      "cases[2].frozen: must be a boolean",
      'cases[3].waitFor: must be "generation"',
      "programBudget.ultra: must be a positive integer",
    ]
  ) {
    assert(error.message.includes(text), text);
  }
});

Deno.test("frozen captures default to 12.5 s of render time", () => {
  const manifest = parseVisualManifest(committed);
  assertEquals(frozenTimeS(manifest), 12.5);
  const { frozenTimeS: _omitted, ...capture } = manifest.capture;
  assertEquals(frozenTimeS({ ...manifest, capture }), DEFAULT_FROZEN_TIME_S);
});

Deno.test("the visual Quality levels equal @toyart/render's QUALITY_LEVELS", () => {
  assertEquals([...VISUAL_QUALITY_LEVELS], [...QUALITY_LEVELS]);
});

Deno.test("M21 §17.2: every Look Target at every Quality, frozen, waiting for generation", () => {
  const manifest = parseVisualManifest(committed);
  for (const slug of ["meadow", "glade", "village", "desert"]) {
    for (const quality of VISUAL_QUALITY_LEVELS) {
      const item = manifest.cases.find((c) => c.id === `look-${slug}-${quality}`);
      assert(item !== undefined, `look-${slug}-${quality}`);
      assertEquals(item.quality, quality);
      assertEquals(item.level, `look${slug[0].toUpperCase()}${slug.slice(1)}`);
      assertEquals(item.frozen, true);
      assertEquals(item.waitFor, "generation");
    }
  }
  const ids = manifest.cases.map((c) => c.id);
  for (
    const id of [
      "look-meadow-bright-noon-high",
      "look-glade-godrays-ultra",
      "look-village-pcss-ultra",
      "mood-blend-zone-high",
      "figure-crowd-high",
      "negctl-environment-off",
    ]
  ) {
    assert(ids.includes(id), id);
  }
  for (const item of manifest.cases.filter((c) => !c.level.startsWith("reference"))) {
    assertEquals(item.frozen, true, `${item.id} is frozen`);
  }
  const control = manifest.cases.find((c) => c.id === "negctl-environment-off");
  assertEquals(control?.against, "look-village-high");
  for (const id of ["look-glade-godrays-ultra", "look-village-pcss-ultra"]) {
    const item = manifest.cases.find((c) => c.id === id)!;
    assert(item.thresholds !== undefined && item.thresholdReason !== undefined, id);
  }
});

Deno.test("M21 §17.2: the Impostor fade series is four cases on one Level and Quality", () => {
  const manifest = parseVisualManifest(committed);
  const series = seriesCases(manifest, "impostor-fade");
  assertEquals(series.map((c) => c.id), [0, 1, 2, 3].map((i) => `impostor-fade-series-${i}-high`));
  assertEquals(new Set(series.map((c) => `${c.level} ${c.quality}`)).size, 1);
});

Deno.test("pending, viewpoint and series are checked; thresholds may only loosen", () => {
  const broken = structuredClone(committed);
  broken.cases[0].pending = "";
  broken.cases[1].viewpoint = 3;
  broken.cases[2].series = "Not Kebab";
  broken.cases[3].series = "lonely";
  broken.cases[4].series = "mixed";
  broken.cases[5].series = "mixed";
  broken.cases[6].thresholds = { maxTileFraction: 0.01 };
  broken.cases[6].thresholdReason = "stricter";
  const error = assertThrows(() => parseVisualManifest(broken), Error);
  for (
    const text of [
      "cases[0].pending: must be a non-empty string",
      "cases[1].viewpoint: must be a non-empty string",
      "cases[2].series: must be a kebab-case string",
      "series lonely: needs at least two cases",
      "series mixed: cases must share one Level and Quality",
      "cases[6].thresholds.maxTileFraction: must not be stricter than the global 0.06",
    ]
  ) {
    assert(
      error.message.includes(text),
      `missing "${text}" in:
${error.message}`,
    );
  }
});

Deno.test("M22 §19.1: the UI cases: three per Screen, four editor shells and the mobile HUD", () => {
  const manifest = parseVisualManifest(committed);
  const ui = manifest.cases.filter((item) => item.ui !== undefined);
  const ids = ui.map((item) => item.id);
  for (const screen of ["title", "pause", "settings", "loading", "hud", "dialogue"]) {
    for (const variant of ["100", "200", "qps"]) assert(ids.includes(`ui-${screen}-${variant}`));
    const at200 = ui.find((item) => item.id === `ui-${screen}-200`)!;
    assertEquals([at200.ui?.screen, at200.ui?.textScale], [screen, 2]);
    assertEquals(ui.find((item) => item.id === `ui-${screen}-qps`)!.ui?.locale, "qps");
  }
  for (const studio of ["dark", "light"] as const) {
    for (const width of [1280, 1920]) {
      const item = ui.find((c) => c.id === `ui-editor-${studio}-${width}`)!;
      assertEquals([item.ui?.screen, item.ui?.studio, item.ui?.viewport?.width], [
        "editor",
        studio,
        width,
      ]);
    }
  }
  assertEquals(ui.find((item) => item.id === "ui-hud-mobile")?.ui?.mobile, true);
  assertEquals(ui.length, 23);
  for (const item of ui) {
    assertEquals([item.level, item.quality], ["referenceDiorama", "medium"], item.id);
    assertEquals(item.expect ?? "match", "match", item.id);
  }
  assertEquals(uiCaseQuery({ screen: "hud" }), "ui=1");
  assertEquals(uiCaseQuery({ screen: "hud", locale: "qps" }), "ui=1&locale=qps");
  assertEquals(uiCaseViewport({ screen: "hud" }), { ...DEFAULT_UI_VIEWPORT });
});

Deno.test("M22 §19.1: a broken ui object lists every problem", () => {
  const broken = structuredClone(committed);
  broken.cases[0].ui = {
    screen: "credits",
    textScale: 3,
    locale: "fr",
    studio: "dark",
    viewport: { width: 0 },
    mobile: "yes",
    extra: 1,
  };
  broken.cases[1].ui = { screen: "hud" };
  broken.cases[1].frozen = true;
  const error = assertThrows(() => parseVisualManifest(broken), Error);
  for (
    const text of [
      "cases[0].ui.screen: must be one of",
      "cases[0].ui.textScale: must be 1 or 2",
      `cases[0].ui.locale: must be "en" or "qps"`,
      "cases[0].ui.viewport.width",
      "cases[0].ui.viewport.height",
      "cases[0].ui.mobile",
      "cases[0].ui.extra: unknown key",
      "cases[1].frozen: is not allowed with ui",
    ]
  ) {
    assert(error.message.includes(text), `missing "${text}" in:\n${error.message}`);
  }
});
