/**
 * Screen-space contact shadows (M21 contract §8.2): the ray march against a recording TSL
 * stand-in (16 steps, floored, uniforms only) and the view-space key light direction.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { PassNode } from "../three_types_post.ts";
import {
  buildContactShadowsStage,
  CONTACT_SHADOW_STEPS,
  writeViewDirection,
} from "./contact_shadows_stage.ts";
import { createPostUniforms } from "./post_uniforms.ts";
import { depthOf, opsOf, recordingThree, recordOf } from "./recording_tsl.ts";

Deno.test("contact shadows: a 16-step march toward the key light, floored last", () => {
  const recording = recordingThree();
  const uniforms = createPostUniforms(recording.three);
  const scenePass = recording.tsl.pass({}, {}) as PassNode;
  const color = recording.tsl.vec4(1, 1, 1, 1);
  const stage = buildContactShadowsStage({
    tsl: recording.tsl,
    color,
    scenePass,
    camera: {},
    uniforms,
  });
  assertEquals(stage.disposables, []);
  const ops = opsOf(stage.color);
  assert(ops.has("getViewPosition") && ops.has("getScreenPosition"));
  assert(ops.has("texture:depth"));
  // The outermost operation floors against the `floor` channel, like AO.
  assertEquals(recordOf(stage.color)?.op, "vec4");
  assertEquals(depthOf(stage.color, "texture:floor"), 3);
  let projections = 0;
  const stack: unknown[] = [stage.color];
  const seen = new Set<unknown>();
  while (stack.length > 0) {
    const record = recordOf(stack.pop());
    if (record === undefined || seen.has(record)) continue;
    seen.add(record);
    if (record.op === "getScreenPosition") projections++;
    stack.push(...record.args, ...Object.values(record.extras));
  }
  assertEquals(projections, CONTACT_SHADOW_STEPS);
  // Only lit, near receivers: the MRT normal against the light, its alpha (0 on grass) and a
  // distance fade (no sky).
  assert(ops.has("texture:normal") && ops.has("dot") && ops.has("smoothstep"));
  assert(ops.has(".w"), "reads the receiver flag in the normal's alpha");
  for (const name of ["time", "deltaTime", "frameId"]) {
    assert(!recording.tslReads.has(name), `reads TSL ${name}`);
  }
});

Deno.test("writeViewDirection: the direction toward the light in view space, normalized", () => {
  const out = { x: 0, y: 0, z: 0 };
  const light = { position: { x: 0, y: 10, z: 0 }, target: { position: { x: 0, y: 0, z: 0 } } };
  // A camera looking straight down (−y world becomes −z view): rotation about x by +90°.
  const elements = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1];
  writeViewDirection(out, light, { matrixWorldInverse: { elements } });
  assertAlmostEquals(out.x, 0);
  assertAlmostEquals(out.y, 0);
  assertAlmostEquals(out.z, -1);
  const kept = { ...out };
  writeViewDirection(out, { position: light.target.position, target: light.target }, {
    matrixWorldInverse: { elements },
  });
  assertEquals(out, kept, "a zero direction keeps the last value");
});
