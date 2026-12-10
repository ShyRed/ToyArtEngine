/**
 * The WOFF2 metrics reader and the fallback face metrics (M22 contract §4.3), on the vendored
 * Latin files of `packages/ui/assets/fonts/`.
 *
 * Needs --allow-read.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import {
  ARIAL_METRICS,
  COURIER_NEW_METRICS,
  fallbackFaceMetrics,
  type FontUnitsMetrics,
  readFontMetrics,
} from "./font_metrics.ts";
import { readWoff2Tables } from "./woff2_tables.ts";

const FONTS = new URL("../../packages/ui/assets/fonts/", import.meta.url);

function latin(folder: string): Uint8Array {
  return Deno.readFileSync(new URL(`${folder}/${folder}-latin-wght-normal.woff2`, FONTS));
}

Deno.test("readFontMetrics: known values of the vendored Latin files", () => {
  const expected: Record<string, FontUnitsMetrics> = {
    "nunito": {
      unitsPerEm: 1000,
      ascender: 1011,
      descender: -353,
      lineGap: 0,
      xAvgCharWidth: 566,
      xWidthAvg: 433,
    },
    "atkinson-hyperlegible-next": {
      unitsPerEm: 1000,
      ascender: 984,
      descender: -316,
      lineGap: 0,
      xAvgCharWidth: 533,
      xWidthAvg: 441,
    },
    "inter": {
      unitsPerEm: 2048,
      ascender: 1984,
      descender: -494,
      lineGap: 0,
      xAvgCharWidth: 1250,
      xWidthAvg: 970,
    },
    "jetbrains-mono": {
      unitsPerEm: 1000,
      ascender: 1020,
      descender: -300,
      lineGap: 0,
      xAvgCharWidth: 602,
      xWidthAvg: 600,
    },
  };
  for (const [folder, metrics] of Object.entries(expected)) {
    assertEquals(readFontMetrics(latin(folder)), metrics, folder);
  }
});

Deno.test("fallbackFaceMetrics: sane overrides for every family", () => {
  for (const folder of ["nunito", "atkinson-hyperlegible-next", "inter", "jetbrains-mono"]) {
    const fallback = folder === "jetbrains-mono" ? COURIER_NEW_METRICS : ARIAL_METRICS;
    const face = fallbackFaceMetrics(readFontMetrics(latin(folder)), fallback);
    assert(face.sizeAdjust > 80 && face.sizeAdjust < 125, `${folder} size ${face.sizeAdjust}`);
    assert(face.ascentOverride > 70 && face.ascentOverride < 120, `${folder} ascent`);
    assert(face.descentOverride > 15 && face.descentOverride < 45, `${folder} descent`);
    assert(face.lineGapOverride >= 0, `${folder} line gap`);
  }
});

Deno.test("fallbackFaceMetrics: Inter against Arial matches the known capsize result", () => {
  const face = fallbackFaceMetrics(readFontMetrics(latin("inter")), ARIAL_METRICS);
  assertAlmostEquals(face.sizeAdjust, 107.3, 0.2);
  assertAlmostEquals(face.ascentOverride, 90.3, 0.3);
  assertAlmostEquals(face.descentOverride, 22.5, 0.3);
});

Deno.test("fallbackFaceMetrics: a font as wide as the fallback keeps its own metrics", () => {
  const face = fallbackFaceMetrics(
    {
      unitsPerEm: 2048,
      ascender: 1854,
      descender: -434,
      lineGap: 67,
      xAvgCharWidth: 904,
      xWidthAvg: 904,
    },
    ARIAL_METRICS,
  );
  assertEquals(face, {
    sizeAdjust: 100,
    ascentOverride: 90.53,
    descentOverride: 21.19,
    lineGapOverride: 3.27,
  });
});

Deno.test("readWoff2Tables: tables by tag; refuses files that are not WOFF2", () => {
  const tables = readWoff2Tables(latin("nunito"));
  for (const tag of ["head", "hhea", "OS/2", "cmap", "hmtx", "glyf"]) assert(tables.has(tag), tag);
  assertEquals(tables.get("head")!.transformed, false);
  assertThrows(() => readWoff2Tables(new Uint8Array(64)), Error, "wOF2");
});
