/**
 * The god-ray post stage (M21 contract §6.2, REN-34): between AO / edge ink and DoF on `high` and
 * `ultra`, a radial blur of the sky/sun occlusion mask toward the screen-space sun at
 * `godRayResolution`, tinted by `shafts.color` and weighted by uniforms (`strength × sunInView`).
 * Absent from graphs whose `PostStages.godRayResolution` is 0.
 *
 * - Implementation note (Seed): the seam passes the colour through unchanged; stream L builds the
 *   mask and the blur here without changing the pipeline's call.
 *
 * @module
 */

import type { PostNode, PostTsl } from "../three_types_post.ts";
import type { PostUniforms } from "./post_uniforms.ts";

/** What the god-ray stage reads. */
export interface GodRaysStageInput {
  readonly tsl: PostTsl;
  /** The scene colour after AO and edge ink. */
  readonly color: PostNode;
  /** The scene pass's view-space depth (sky where it reaches the far plane). */
  readonly viewZ: PostNode;
  readonly uniforms: PostUniforms;
  /** Resolution scale of the stage (`QualitySettings.godRayResolution`, > 0). */
  readonly resolution: number;
}

/** The god-ray stage's output colour and the nodes the pipeline disposes with it. */
export interface GodRaysStage {
  readonly color: PostNode;
  readonly disposables: readonly { dispose(): void }[];
}

/** Builds the god-ray stage (a pass-through seam until stream L fills it). */
export function buildGodRaysStage(input: GodRaysStageInput): GodRaysStage {
  return { color: input.color, disposables: [] };
}
