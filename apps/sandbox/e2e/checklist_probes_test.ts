/**
 * Checklist pixel probes (M03 contract §13.4, §16.0 QA-04 row) on synthetic images.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { solidImage } from "../../../tools/visual/rgba_image.ts";
import { fillRect, paintRing } from "../../../tools/visual/synthetic_images.ts";
import {
  noPureBlack,
  probeScale,
  READABILITY_CAPTURE,
  readableAgainstSurround,
  runChecklistProbes,
} from "./checklist_probes.ts";

const GRASS: [number, number, number] = [120, 170, 90];

Deno.test("noPureBlack passes a capture without near-black pixels", () => {
  const image = solidImage(640, 360, GRASS);
  fillRect(image, { x: 0, y: 0, width: 640, height: 4 }, [52, 46, 60]); // L about 0.30
  assertEquals(noPureBlack(image).pass, true);
});

Deno.test("noPureBlack fails when more than 0.1 % of the pixels are pure black", () => {
  const image = solidImage(640, 360, GRASS);
  fillRect(image, { x: 0, y: 0, width: 640, height: 1 }, [0, 0, 0]); // 640 px = 0.28 %
  const result = noPureBlack(image);
  assertEquals(result.pass, false);
  assertEquals(result.value, 0);
});

Deno.test("noPureBlack ignores a handful of dark pixels below the 0.1th percentile", () => {
  const image = solidImage(640, 360, GRASS);
  fillRect(image, { x: 10, y: 10, width: 10, height: 10 }, [0, 0, 0]); // 100 px = 0.04 %
  assertEquals(noPureBlack(image).pass, true);
});

Deno.test("a hero clearly lighter than its surround is readable", () => {
  const image = solidImage(640, 360, GRASS);
  const rect = { x: 300, y: 150, width: 30, height: 50 };
  fillRect(image, rect, [245, 240, 225]);
  const result = readableAgainstSurround("heroReadable", image, rect);
  assertEquals(result.pass, true, result.detail);
});

Deno.test("a hero of nearly the ground's lightness without a ring is not readable", () => {
  const image = solidImage(640, 360, GRASS);
  const rect = { x: 300, y: 150, width: 30, height: 50 };
  fillRect(image, rect, [150, 150, 110]);
  assertEquals(readableAgainstSurround("heroReadable", image, rect).pass, false);
});

Deno.test("a dark 2 px ring just outside the rect makes a low-contrast hero readable", () => {
  const image = solidImage(640, 360, GRASS);
  const rect = { x: 300, y: 150, width: 30, height: 50 };
  fillRect(image, { x: 298, y: 148, width: 34, height: 54 }, [40, 40, 50]);
  fillRect(image, rect, [150, 150, 110]);
  const result = readableAgainstSurround("heroReadable", image, rect);
  assertEquals(result.pass, true, result.detail);
});

Deno.test("an Entity without a rect, or off screen, fails", () => {
  const image = solidImage(64, 64, GRASS);
  assertEquals(readableAgainstSurround("gearReadable", image, null).pass, false);
  assertEquals(
    readableAgainstSurround("gearReadable", image, { x: 100, y: 0, width: 5, height: 5 }).pass,
    false,
  );
});

Deno.test("a rect at the image edge measures only the clipped surround", () => {
  const image = solidImage(64, 64, GRASS);
  const rect = { x: -4, y: -4, width: 12, height: 12 };
  fillRect(image, { x: 0, y: 0, width: 8, height: 8 }, [245, 240, 225]);
  assertEquals(readableAgainstSurround("gearReadable", image, rect).pass, true);
});

Deno.test("runChecklistProbes reports the three probes by name", () => {
  const image = solidImage(64, 64, GRASS);
  const results = runChecklistProbes(image, { hero: null, gear: null });
  assertEquals(results.map((r) => r.name), ["noPureBlack", "heroReadable", "gearReadable"]);
  assert(results[0].pass);
});

// Silhouette-aware geometry: screenRect is a bounding box, so the rect is larger than the toy.
const DISC_CENTER = { x: 320, y: 180 };
/** A bounding box 5 px larger than a disc of radius 15 on every side. */
const INFLATED_RECT = { x: 300, y: 160, width: 40, height: 40 };
/** Close to GRASS in lightness (ΔL about 0.03): readable only through a ring. */
const NEAR_GRASS: [number, number, number] = [140, 170, 100];
const OUTLINE: [number, number, number] = [60, 50, 40];

Deno.test("a disc is measured at its own lightness, not the background in its bounding box corners", () => {
  const image = solidImage(640, 360, GRASS);
  paintRing(image, DISC_CENTER, 0, 15, [200, 225, 170]);
  const result = readableAgainstSurround("gearReadable", image, INFLATED_RECT);
  assertEquals(result.pass, true, result.detail);
  assert(result.detail.startsWith("core L"), result.detail);
});

Deno.test("a 1 px outline around a low-contrast disc is a ring even inside an inflated rect", () => {
  const image = solidImage(640, 360, GRASS);
  paintRing(image, DISC_CENTER, 0, 15, NEAR_GRASS);
  paintRing(image, DISC_CENTER, 15, 16, OUTLINE);
  const result = readableAgainstSurround("gearReadable", image, INFLATED_RECT);
  assertEquals(result.pass, true, result.detail);
});

Deno.test("the same disc without its outline is not readable", () => {
  const image = solidImage(640, 360, GRASS);
  paintRing(image, DISC_CENTER, 0, 15, NEAR_GRASS);
  assertEquals(readableAgainstSurround("gearReadable", image, INFLATED_RECT).pass, false);
});

Deno.test("dark shading on one side of the silhouette is not a ring", () => {
  const image = solidImage(640, 360, GRASS);
  paintRing(image, DISC_CENTER, 0, 15, NEAR_GRASS);
  fillRect(image, { x: 330, y: 160, width: 10, height: 40 }, OUTLINE); // right side only
  paintRing(image, DISC_CENTER, 0, 10, NEAR_GRASS);
  assertEquals(readableAgainstSurround("gearReadable", image, INFLATED_RECT).pass, false);
});

Deno.test("lengths scale with the capture height: the same scene at 1080 p reads the same", () => {
  assertEquals(probeScale({ height: 360 }), 1);
  assertEquals(probeScale({ height: READABILITY_CAPTURE.height }), 3);
  const scale = 3;
  const image = solidImage(640 * scale, 360 * scale, GRASS);
  const center = { x: DISC_CENTER.x * scale, y: DISC_CENTER.y * scale };
  paintRing(image, center, 0, 15 * scale, NEAR_GRASS);
  const rect = {
    x: INFLATED_RECT.x * scale,
    y: INFLATED_RECT.y * scale,
    width: INFLATED_RECT.width * scale,
    height: INFLATED_RECT.height * scale,
  };
  assertEquals(readableAgainstSurround("gearReadable", image, rect).pass, false, "no outline");
  paintRing(image, center, 15 * scale, 15 * scale + 2, OUTLINE);
  const outlined = readableAgainstSurround("gearReadable", image, rect);
  assertEquals(outlined.pass, true, outlined.detail);
});

Deno.test("runChecklistProbes reads readability from the reference-size capture", () => {
  const base = solidImage(64, 36, GRASS);
  const reference = solidImage(192, 108, GRASS);
  fillRect(reference, { x: 90, y: 50, width: 12, height: 12 }, [245, 240, 225]);
  const rect = { x: 90, y: 50, width: 12, height: 12 };
  const results = runChecklistProbes(base, { hero: rect, gear: rect }, reference);
  assertEquals(results.map((r) => r.pass), [true, true, true]);
  assert(runChecklistProbes(base, { hero: rect, gear: rect }).slice(1).every((r) => !r.pass));
});
