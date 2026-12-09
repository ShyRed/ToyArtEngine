/**
 * Screen-space contact shadows (M21 contract §8.2, REN-37): at `ultra` only, a
 * {@link CONTACT_SHADOW_STEPS}-step depth ray march toward the key light over
 * {@link CONTACT_SHADOW_LENGTH_M}, applied with the `floor` rule after AO. Absent from graphs whose
 * `PostStages.contactShadows` is false.
 *
 * Per pixel: the view position comes from the scene pass depth; each step moves toward the key
 * light in view space, projects back to the screen and compares with the depth there. A surface in
 * front of the ray by less than {@link CONTACT_SHADOW_THICKNESS_M} occludes it; the darkening
 * tints toward `aoTintNorm` like AO and is floored against the `floor` MRT channel.
 *
 * The march only darkens what the key light reaches: pixels whose MRT view normal faces the light
 * (ramping in over {@link CONTACT_SHADOW_FACING_RAMP} of N·L), nearer than
 * {@link CONTACT_SHADOW_FADE_END_M} and whose material receives contact shadows (the normal's
 * alpha, 0 on grass: `createToyNormalOutput`). A surface turned away from the light, or the sky at
 * the far plane, otherwise "hits" itself on the first step (the ray leaves it behind the depth
 * there), and grass blades shadow each other across the field; the AO tint then covered the sky,
 * every back-lit surface and the grass, a cooler grade than `high` (I1: Quality adds detail, never
 * changes the look).
 *
 * Every input is a uniform (I2): the camera matrices by reference, the key light's view-space
 * direction (`keyLightView`) written before each render. The ray start is offset by interleaved
 * gradient noise of the screen position (no time input, so captures stay deterministic).
 *
 * @module
 */

import type { PassNode, PostNode, PostTsl, PostUniform } from "../three_types_post.ts";
import type { PostUniforms } from "./post_uniforms.ts";

/** Ray march steps (M21 §8.2). */
export const CONTACT_SHADOW_STEPS = 16;
/** Ray length toward the key light, metres (TUNED). */
export const CONTACT_SHADOW_LENGTH_M = 0.4;
/** Depth behind a surface that still counts as occluding, metres (TUNED). */
export const CONTACT_SHADOW_THICKNESS_M = 0.15;
/** Darkness of a full contact shadow before the floor (TUNED). */
export const CONTACT_SHADOW_STRENGTH = 0.65;
/** N·L over which the march fades in on surfaces turning toward the key light (TUNED). */
export const CONTACT_SHADOW_FACING_RAMP = 0.15;
/** View distance where contact shadows start to fade out, metres (TUNED). */
export const CONTACT_SHADOW_FADE_START_M = 25;
/** View distance from which there are no contact shadows (sub-pixel there), metres (TUNED). */
export const CONTACT_SHADOW_FADE_END_M = 40;
/** Name of the key light in the scene (`LightingRig`). */
export const KEY_LIGHT_NAME = "toyart:keyLight";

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

/** The camera members the stage reads (three's `Camera`). */
interface StageCamera {
  readonly projectionMatrix: unknown;
  readonly projectionMatrixInverse: unknown;
  readonly matrixWorldInverse: { readonly elements: ArrayLike<number> };
}

/** The key light members the stage reads (placed at `target + direction · distance`). */
interface KeyLight {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly target: {
    readonly position: { readonly x: number; readonly y: number; readonly z: number };
  };
}

/** The TSL members beyond {@link PostTsl} the stage uses. */
interface ContactTsl extends Omit<PostTsl, "uniform"> {
  uniform(value: unknown): PostUniform<unknown>;
  getViewPosition(screenPosition: unknown, depth: unknown, projectionInverse: unknown): PostNode;
  getScreenPosition(viewPosition: unknown, projection: unknown): PostNode;
  interleavedGradientNoise(position: unknown): PostNode;
}

/** A uniform holding a view-space direction, rewritten before each render. */
interface DirectionUniform {
  readonly value: { x: number; y: number; z: number };
  onRenderUpdate(callback: () => void): unknown;
}

/** Builds the contact shadow stage. */
export function buildContactShadowsStage(input: ContactShadowsStageInput): ContactShadowsStage {
  const tsl = input.tsl as unknown as ContactTsl;
  const camera = input.camera as StageCamera;
  const projection = tsl.uniform(camera.projectionMatrix);
  const projectionInverse = tsl.uniform(camera.projectionMatrixInverse);
  const lightDirection = input.uniforms.keyLightView as unknown as DirectionUniform & PostNode;
  const keyLight = keyLightOf(input.scenePass);
  lightDirection.onRenderUpdate(() => {
    const light = keyLight();
    if (light !== null) writeViewDirection(lightDirection.value, light, camera);
  });

  const depth = input.scenePass.getTextureNode("depth") as PostNode & {
    sample(uv: unknown): PostNode;
  };
  const uv = tsl.screenUV;
  const start = tsl.getViewPosition(uv, depth.sample(uv).x, projectionInverse);
  const stepLength = CONTACT_SHADOW_LENGTH_M / CONTACT_SHADOW_STEPS;
  const jitter = tsl.interleavedGradientNoise(tsl.screenCoordinate.xy);
  const step = lightDirection.mul(stepLength);
  let occlusion: PostNode = tsl.float(0);
  for (let index = 1; index <= CONTACT_SHADOW_STEPS; index++) {
    const point = start.add(step.mul(jitter.add(index - 1)));
    const pointUv = tsl.getScreenPosition(point, projection);
    const sceneZ = tsl.getViewPosition(pointUv, depth.sample(pointUv).x, projectionInverse).z;
    const inFront = sceneZ.sub(point.z); // > 0: the scene surface is nearer the camera
    const onScreen = tsl.step(0, pointUv.x).mul(tsl.step(pointUv.x, 1))
      .mul(tsl.step(0, pointUv.y)).mul(tsl.step(pointUv.y, 1));
    const hit = tsl.step(0.01, inFront).mul(tsl.step(inFront, CONTACT_SHADOW_THICKNESS_M))
      .mul(onScreen);
    // Hits near the start count fully; far ones fade so the shadow tapers.
    occlusion = tsl.max(occlusion, hit.mul(1 - (index - 1) / CONTACT_SHADOW_STEPS));
  }
  // Only where the key light reaches: lit side, in contact-shadow range (not the sky).
  const normal = input.scenePass.getTextureNode("normal");
  const receives = normal.w; // 0 on materials flagged NO_CONTACT_SHADOWS (grass)
  const facing = tsl.smoothstep(
    0,
    CONTACT_SHADOW_FACING_RAMP,
    tsl.dot(normal.xyz, lightDirection),
  ).mul(receives);
  const near = tsl.smoothstep(
    CONTACT_SHADOW_FADE_START_M,
    CONTACT_SHADOW_FADE_END_M,
    start.z.negate(),
  ).oneMinus();
  const amount = occlusion.mul(facing).mul(near).mul(CONTACT_SHADOW_STRENGTH);
  const tinted = input.color.rgb.mul(
    tsl.mix(tsl.vec3(1, 1, 1), input.uniforms.aoTintNorm, amount),
  );
  const floor = input.scenePass.getTextureNode("floor").rgb;
  return { color: tsl.vec4(tsl.max(tinted, floor), 1), disposables: [] };
}

/** Looks the key light up in the pass's scene once it exists (the rig adds it at start). */
function keyLightOf(scenePass: PassNode): () => KeyLight | null {
  let light: KeyLight | null = null;
  return () => {
    if (light !== null) return light;
    const scene = (scenePass as unknown as {
      readonly scene?: { getObjectByName?(name: string): unknown };
    }).scene;
    light = (scene?.getObjectByName?.(KEY_LIGHT_NAME) as KeyLight | undefined) ?? null;
    return light;
  };
}

/** Writes the unit direction toward the key light in the camera's view space (no allocation). */
export function writeViewDirection(
  out: { x: number; y: number; z: number },
  light: KeyLight,
  camera: Pick<StageCamera, "matrixWorldInverse">,
): void {
  const x = light.position.x - light.target.position.x;
  const y = light.position.y - light.target.position.y;
  const z = light.position.z - light.target.position.z;
  const e = camera.matrixWorldInverse.elements;
  const vx = e[0] * x + e[4] * y + e[8] * z;
  const vy = e[1] * x + e[5] * y + e[9] * z;
  const vz = e[2] * x + e[6] * y + e[10] * z;
  const length = Math.hypot(vx, vy, vz);
  if (length < 1e-6) return;
  out.x = vx / length;
  out.y = vy / length;
  out.z = vz / length;
}
