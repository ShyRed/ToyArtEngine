/**
 * Shaped blobs, squash and contact-AO decals (M21 contract §8.2).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { blobFalloff, blobRadius } from "./blob_params.ts";
import {
  BLOB_KIND_CAPSULE,
  BLOB_KIND_ROUND,
  blobShape,
  blobShapeFalloff,
  type BlobShapeInput,
  blobSquash,
  CONTACT_AO_RADIUS_SCALE,
  contactAoAlpha,
  contactAoShape,
  createBlobShape,
  drawsContactAo,
  resolveBlobShape,
} from "./blob_shape_params.ts";

Deno.test("resolveBlobShape: auto is an oval above aspect 1.3, else a disc", () => {
  assertEquals(resolveBlobShape("auto", 1, 1), "disc");
  assertEquals(resolveBlobShape("auto", 1.3, 1), "disc");
  assertEquals(resolveBlobShape("auto", 1, 1.4), "oval");
  assertEquals(resolveBlobShape("capsule", 1, 1), "capsule");
  assertEquals(resolveBlobShape("disc", 3, 1), "disc");
});

/** A blob shape input from its values in field order. */
function input(
  radiusScale: number,
  footprintX: number,
  footprintZ: number,
  heightAboveGround: number,
  feelX: number,
  feelY: number,
  feelZ: number,
): BlobShapeInput {
  return { radiusScale, footprintX, footprintZ, heightAboveGround, feelX, feelY, feelZ };
}

Deno.test("blobShape: a disc at rest is the M03 blob (larger side, grown with height)", () => {
  const shape = blobShape("disc", input(0.6, 0.5, 0.8, 1, 1, 1, 1), createBlobShape());
  assertEquals(shape.kind, BLOB_KIND_ROUND);
  assertAlmostEquals(shape.radiusX, blobRadius(0.6, 0.5, 0.8, 1), 1e-12);
  assertEquals(shape.radiusX, shape.radiusZ);
  assertEquals(shape.aspect, 1);
});

Deno.test("blobShape: squash widens the blob, stretch does not shrink it below the feel scale", () => {
  const rest = blobShape("disc", input(0.6, 1, 1, 0, 1, 1, 1), createBlobShape()).radiusX;
  const squashed = blobShape("disc", input(0.6, 1, 1, 0, 1.2, 0.6, 1.2), createBlobShape()).radiusX;
  assertAlmostEquals(squashed, rest * 1.2 * (1 + 0.5 * 0.4), 1e-12);
  assertEquals(blobSquash(1.3), 0);
  assertAlmostEquals(blobSquash(0.75), 0.25, 1e-12);
  assertEquals(blobSquash(-1), 1);
});

Deno.test("blobShape: ovals and capsules keep the footprint's proportions along the long side", () => {
  const oval = blobShape("oval", input(0.5, 1, 2, 0, 1, 1, 1), createBlobShape());
  assertEquals(oval.alongZ, true);
  assertAlmostEquals(oval.aspect, 2, 1e-12);
  assertAlmostEquals(oval.radiusX, 1, 1e-12);
  const capsule = blobShape("capsule", input(0.5, 3, 1, 0, 1, 1, 1), createBlobShape());
  assertEquals(capsule.kind, BLOB_KIND_CAPSULE);
  assertEquals(capsule.alongZ, false);
  assertAlmostEquals(capsule.aspect, 3, 1e-12);
});

Deno.test("blobShapeFalloff: a round shape at softness 0 is the M03 disc falloff", () => {
  for (const d of [0, 0.1, 0.3, 0.6, 0.9, 1]) {
    // The M03 falloff takes the distance in uv units (radius 0.5).
    assertAlmostEquals(blobShapeFalloff(BLOB_KIND_ROUND, 1, 0, d, 0), blobFalloff(d / 2), 1e-12);
  }
});

Deno.test("blobShapeFalloff: a capsule is full along its segment and fades at its caps", () => {
  assertEquals(blobShapeFalloff(BLOB_KIND_CAPSULE, 3, 0, 0.6, 0), 1);
  assert(blobShapeFalloff(BLOB_KIND_ROUND, 3, 0, 0.6, 0) < 1, "an oval fades along X");
  assertEquals(blobShapeFalloff(BLOB_KIND_CAPSULE, 3, 0, 1, 0), 0);
  assert(blobShapeFalloff(BLOB_KIND_ROUND, 1, 1, 0.1, 0) < 1, "soft decals fade from the centre");
});

Deno.test("contact AO: 1.2 × the footprint radius, alpha from both strengths, never on dynamic bodies", () => {
  const shape = contactAoShape(2, 1, createBlobShape());
  assertAlmostEquals(shape.radiusX, CONTACT_AO_RADIUS_SCALE, 1e-12);
  assertAlmostEquals(shape.aspect, 2, 1e-12);
  assertAlmostEquals(contactAoAlpha(0.6, 0.5), 0.3, 1e-12);
  assertEquals(contactAoAlpha(2, 2), 1);
  assertEquals(drawsContactAo(true, undefined), true);
  assertEquals(drawsContactAo(true, "fixed"), true);
  assertEquals(drawsContactAo(true, "dynamic"), false);
  assertEquals(drawsContactAo(false, undefined), false);
});
