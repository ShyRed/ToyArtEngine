/**
 * The browser-free rules of the M21 e2e tests (`look_checks.ts`): the frozen page query, which
 * logged entries fail a render check, the drawn-Frame judgement, crops and their difference.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { solidImage } from "../../../tools/visual/rgba_image.ts";
import { stripes } from "../../../tools/visual/synthetic_images.ts";
import {
  cropAround,
  failingEntries,
  LOOK_FROZEN_TIME_S,
  lookQuery,
  meanAbsoluteDifference,
  undrawnProblem,
} from "./look_checks.ts";

Deno.test("lookQuery freezes render time by default and takes extra parameters", () => {
  const query = new URLSearchParams(lookQuery("lookGlade", "high", "webgl2"));
  assertEquals(query.get("frozen"), String(LOOK_FROZEN_TIME_S));
  assertEquals(query.get("renderer"), "webgl2");
  assertEquals(query.get("automation"), "1");
  assertEquals(query.get("ui"), "0");
  const live = new URLSearchParams(
    lookQuery("lookGlade", "low", "webgpu", { frozen: false, extra: { nocache: "1" } }),
  );
  assertEquals(live.get("frozen"), null);
  assertEquals(live.get("nocache"), "1");
});

Deno.test("errors, TAE2013 and TAE2023 fail a render check; other warnings do not", () => {
  const failing = failingEntries([
    { code: "TAE2023", level: "warn", message: "pipelines 170 > 160" },
    { code: "TAE2013", level: "warn", message: "recompile" },
    { code: "TAE2021", level: "warn", message: "environment fallback" },
    { code: "TAE1105", level: "error", message: "system failed" },
  ]);
  assertEquals(failing, [
    "TAE2023 pipelines 170 > 160",
    "TAE2013 recompile",
    "TAE1105 system failed",
  ]);
});

Deno.test("a black or single-colour capture is not a drawn Frame; a varied one is", () => {
  assertStringIncludes(undrawnProblem(solidImage(8, 8, [0, 0, 0]))!, "black");
  assertStringIncludes(undrawnProblem(solidImage(8, 8, [120, 160, 90]))!, "blank");
  const colors = Array.from({ length: 20 }, (_, i) => [40 + i * 8, 90, 120] as const);
  assertEquals(undrawnProblem(stripes(40, 4, colors, 2)), null);
});

Deno.test("cropAround clamps to the image; meanAbsoluteDifference compares crops", () => {
  const image = stripes(10, 10, [[0, 0, 0], [255, 255, 255]], 5);
  const crop = cropAround(image, 0, 0, 4, 4);
  assertEquals([crop.width, crop.height], [4, 4]);
  assertEquals(crop.rgba[0], 0);
  const right = cropAround(image, 10, 10, 4, 4);
  assertEquals(right.rgba[0], 255);
  assertEquals(meanAbsoluteDifference(crop, right), 255);
  assertEquals(meanAbsoluteDifference(crop, crop), 0);
  assert(cropAround(image, 5, 5, 40, 40).width === 10);
  assertThrows(() => meanAbsoluteDifference(crop, image), Error, "size");
});
