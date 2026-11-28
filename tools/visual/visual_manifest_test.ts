/**
 * The committed QA-04 manifest (M03 contract §13.3, §16.0 QA-04 row, invariant U12): it parses,
 * its flags equal `SWIFTSHADER_FLAGS`, its Playwright version equals the root import map's, every
 * negative control names an existing `match` case, ids are unique kebab-case; broken manifests
 * throw with every problem listed.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { SWIFTSHADER_FLAGS } from "../../apps/sandbox/e2e/browser_flags.ts";
import { caseThresholds, parseVisualManifest, VISUAL_LEVELS } from "./visual_manifest.ts";

const manifestUrl = new URL("../../apps/sandbox/baselines/manifest.json", import.meta.url);
const committed = JSON.parse(await Deno.readTextFile(manifestUrl));

Deno.test("the committed manifest parses", () => {
  const manifest = parseVisualManifest(committed);
  assertEquals(manifest.capture, { width: 640, height: 360, ticks: 30, deviceScaleFactor: 1 });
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
  const matches = manifest.cases.filter((item) => (item.expect ?? "match") === "match");
  const controls = manifest.cases.filter((item) => item.expect === "differs");
  assertEquals(matches.length, 7);
  assertEquals(controls.length, 3);
  for (const level of VISUAL_LEVELS) {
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
  broken.version = 2;
  broken.capture.width = 0;
  broken.cases[1].id = "diorama-low"; // duplicate
  broken.cases[2].id = "Not Kebab";
  broken.cases[7].against = "nope";
  delete broken.cases[8].against;
  broken.cases[0].extra = true;
  const error = assertThrows(() => parseVisualManifest(broken), Error);
  for (
    const expected of [
      "version: must be 1",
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
