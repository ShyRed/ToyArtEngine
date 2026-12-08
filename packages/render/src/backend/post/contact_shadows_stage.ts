/**
 * Screen-space contact shadows (M21 contract §8.2, REN-37): at `ultra` only, a 16-step depth ray
 * march toward the key light over 0.4 m, applied with the `floor` rule after AO. Absent from graphs
 * whose `PostStages.contactShadows` is false.
 *
 * - Implementation note (Seed): the seam passes the colour through unchanged; stream I builds the
 *   ray march here without changing the pipeline's call.
 *
 * @module
 */

import type { PassNode, PostNode, PostTsl } from "../three_types_post.ts";
import type { PostUniforms } from "./post_uniforms.ts";

/** What the contact shadow stage reads. */
export interface ContactShadowsStageInput {
  readonly tsl: PostTsl;
  /** The scene colour after AO. */
  readonly color: PostNode;
  readonly scenePass: PassNode;
  readonly camera: unknown;
  readonly uniforms: PostUniforms;
}

/** The stage's output colour and the nodes the pipeline disposes with it. */
export interface ContactShadowsStage {
  readonly color: PostNode;
  readonly disposables: readonly { dispose(): void }[];
}

/** Builds the contact shadow stage (a pass-through seam until stream I fills it). */
export function buildContactShadowsStage(input: ContactShadowsStageInput): ContactShadowsStage {
  return { color: input.color, disposables: [] };
}
