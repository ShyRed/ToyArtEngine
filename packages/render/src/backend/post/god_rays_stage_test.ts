/**
 * The god-ray stage against the recording TSL stand-in (M21 contract §6.2): present only where
 * `godRayResolution > 0`, built from uniforms (one set per backend), 32 fixed taps of one mask
 * rendered at the stage resolution.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { QUALITY_LEVELS } from "../../quality.ts";
import { buildGodRaysStage, GOD_RAY_SAMPLES, godRayUniformsOf } from "./god_rays_stage.ts";
import { createPostUniforms } from "./post_uniforms.ts";
import { postStages } from "../../post/post_params.ts";
import { opsOf, recordingThree } from "./recording_tsl.ts";
import type { PostNode } from "../three_types_post.ts";

Deno.test("god rays: only high and ultra build the stage", () => {
  const levels = QUALITY_LEVELS.filter((level) => postStages(level, "webgpu").godRayResolution > 0);
  assertEquals(levels, ["high", "ultra"]);
});

Deno.test("god rays: one mask texture at the stage resolution, sampled 32 times; uniforms only", () => {
  const { three, tsl } = recordingThree();
  const uniforms = createPostUniforms(three);
  const color = tsl.vec4(0.5, 0.5, 0.5, 1) as unknown as PostNode;
  const viewZ = tsl.float(-10) as unknown as PostNode;
  const stage = buildGodRaysStage({ tsl, color, viewZ, uniforms, resolution: 0.5 });
  assertEquals(stage.disposables.length, 1, "the mask texture");
  const ops = opsOf(stage.color);
  assert(ops.has("convertToTexture"), [...ops].join(","));
  assert(ops.has("sample"));
  assert(!ops.has("time"), "no wall clock");
  const rays = godRayUniformsOf(tsl, uniforms);
  assertEquals(godRayUniformsOf(tsl, uniforms), rays, "one set per backend");
  assert(rays !== godRayUniformsOf(tsl, createPostUniforms(three)));
  assertEquals(GOD_RAY_SAMPLES, 32);
});
