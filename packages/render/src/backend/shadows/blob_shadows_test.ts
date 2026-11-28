/**
 * Blob shadows (REN-11, M03 contract §7.4): one InstancedMesh for every blob, at most 8
 * `groundBelow` casts per Frame (airborne characters first), grounded characters use `groundY`,
 * no physics seam means the object's own base, radius and alpha from the style and height.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { type EntityId, vec3 } from "@toyart/core";
import type { CameraPhysics } from "../../render_plugin.ts";
import { styleFixture } from "../../materials/style_state_fixture.ts";
import type { MeshSlot, SyncFrame } from "../render_sync_types.ts";
import { StyleUniforms } from "../style_uniforms.ts";
import { recordingThree } from "../three_stand_in.ts";
import { BlobShadows } from "./blob_shadows.ts";

function slot(id: number, role: MeshSlot["role"], x: number, baseY: number): MeshSlot {
  return {
    id: id as EntityId,
    object: { visible: true },
    worldPosition: vec3.create(x, baseY + 0.5, 0),
    role,
    blobShadow: "auto",
    baseY,
    footprintX: 1,
    footprintZ: 0.5,
    groundY: Number.NaN,
  } as unknown as MeshSlot;
}

/** A physics seam: ground at y = 0 everywhere; ids < 100 are characters. */
function physics(grounded: (id: number) => boolean) {
  const casts: number[] = [];
  const seam: CameraPhysics = {
    castSphere: () => null,
    grounded: (id) => (id < 100 ? grounded(id) : undefined),
    groundY: (id) => (id < 100 ? 0.25 : undefined),
    groundBelow: (_origin, _max, ignore) => {
      casts.push(ignore as number);
      return 0;
    },
  };
  return { seam, casts };
}

function setup(cameraPhysics?: CameraPhysics, hasFloorChannel = true) {
  const { three } = recordingThree();
  const uniforms = new StyleUniforms(three);
  const { style } = styleFixture("diorama");
  uniforms.upload(style, 1);
  const blobs = new BlobShadows(three, uniforms.shared, { cameraPhysics, hasFloorChannel });
  const frame = {
    style,
    uniforms,
    alpha: 1,
    tick: 0,
    origin: vec3.create(),
  } as unknown as SyncFrame;
  return { blobs, frame };
}

Deno.test("one instanced draw holds every blob; environment slots get none", () => {
  const { blobs, frame } = setup();
  const slots = [
    slot(1, "player", 0, 0),
    slot(2, "collectible", 2, 0),
    slot(3, "environment", 4, 0),
  ];
  blobs.update(slots, frame);
  assertEquals(blobs.mesh.count, 2);
  const matrices = blobs.mesh.instanceMatrix.array;
  // Radius = 0.6 × max(1, 0.5) = 0.6 → disc scale (diameter) 1.2 at height 0.
  assertAlmostEquals(matrices[0], 1.2, 1e-9);
  assertAlmostEquals(matrices[10], 1.2, 1e-9);
  assertAlmostEquals(matrices[12 + 16], 2, 1e-9, "second blob under the collectible");
});

Deno.test("without the physics seam a blob sits at its object's base at full opacity", () => {
  const { blobs, frame } = setup();
  blobs.update([slot(1, "player", 0, 3)], frame);
  assertAlmostEquals(blobs.mesh.instanceMatrix.array[13], 3.01, 1e-9);
  assertEquals(blobs.castsLastFrame, 0);
});

Deno.test("grounded characters use groundY; at most 8 casts per Frame, airborne characters first", () => {
  const { seam, casts } = physics((id) => id !== 7 && id !== 8);
  const { blobs, frame } = setup(seam);
  const slots: MeshSlot[] = [];
  for (let id = 1; id <= 10; id++) slots.push(slot(id, "character", id, 2));
  for (let id = 100; id < 120; id++) slots.push(slot(id, "collectible", id, 1));
  blobs.update(slots, frame);
  assert(casts.length <= 8, `${casts.length} casts`);
  assertEquals(casts.slice(0, 2), [7, 8], "airborne characters are cast first");
  assertEquals(slots[0].groundY, 0.25, "grounded characters read groundY without a cast");
  // Every non-character gets its ground within a few Frames (round-robin).
  for (let frameIndex = 0; frameIndex < 5; frameIndex++) {
    casts.length = 0;
    blobs.update(slots, frame);
    assert(casts.length <= 8);
  }
  assert(slots.every((s) => !Number.isNaN(s.groundY)), "every blob found its ground");
});

Deno.test("blob height shrinks opacity and grows the radius; low clamps alpha to 1 − minBrightness", () => {
  const { seam } = physics(() => false);
  const { blobs, frame } = setup(seam, false);
  const high = slot(200, "collectible", 0, 1.5);
  blobs.update([high], frame);
  assertAlmostEquals(blobs.alphaOf(0), 0.35 * 0.5, 1e-6, "half faded at 1.5 m");
  assertAlmostEquals(blobs.mesh.instanceMatrix.array[0], 2 * 0.6 * 1 * 1.15, 1e-9);
  assertAlmostEquals(blobs.alphaCap, 1 - 0.58, 1e-9, "Diorama minBrightness 0.58 on low");
  blobs.setFloorChannel(true);
  blobs.update([high], frame);
  assertEquals(blobs.alphaCap, 1);
});
