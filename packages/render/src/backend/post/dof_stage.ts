/**
 * Post stage 3, depth of field: tilt-shift and stage in one graph (M03 contract §8.2). Each
 * Quality Preset fixes its blur levels (`gaussianBlur`'s sigma is build-time); the per-pixel radius
 * becomes mix weights over them, so style only moves uniforms. Mirrored on the CPU by
 * `post/dof_params.ts` (tested there).
 *
 * ```text
 * r@1080 = w(tiltShift) · mTilt · maxBlurTilt + w(stage) · rStage;  r_px = r · viewportHeight / 1080
 * c      = mix(mix(mix(sharp, S, t0), A, t1), B, t2)          lite: mix(sharp, L, saturate(r / 8))
 * c     *= mix(1, highlightBoost, mTilt · w(tiltShift) · step(0.9, luminance(blurred)))
 * ```
 *
 * `screenUV` has y = 0 at the top; depths are positive distances (`−viewZ`).
 *
 * @module
 */

import { dofLevels } from "../../post/dof_params.ts";
import { REFERENCE_HEIGHT_PX } from "../../post/post_params.ts";
import type { QualitySettings } from "../../quality.ts";
import type { BlurNode, PassNode, PostAddons, PostNode, PostTsl } from "../three_types_post.ts";
import type { PostUniforms } from "./post_uniforms.ts";

/** The DoF stage's output and its blur nodes (disposed with the pipeline). */
export interface DofStage {
  readonly color: PostNode;
  readonly blurs: readonly BlurNode[];
}

/** Horizontal radius at half the vertical one (diorama.md "horizontal 0.5x"). */
const BLUR_DIRECTION: readonly [number, number] = [0.5, 1];

/** Builds stage 3 on `sharp` (a texture node of the color so far). */
export function buildDofStage(
  tsl: PostTsl,
  addons: Pick<PostAddons, "gaussianBlur">,
  scenePass: PassNode,
  sharp: PostNode,
  uniforms: PostUniforms,
  kind: QualitySettings["dof"],
): DofStage {
  const u = uniforms;
  const depth = scenePass.getViewZNode().negate();
  const uvY = tsl.screenUV.y;
  const mScreen = tsl.smoothstep(
    0,
    u.dofFalloff,
    tsl.max(uvY.sub(u.dofCenter).abs().sub(u.dofBand), 0),
  );
  const offset = depth.sub(u.dofFocusDepth).abs();
  const mDepth = offset.div(6).saturate().mul(tsl.step(1.5, offset));
  const mTilt = tsl.mix(mScreen, tsl.max(mScreen, mDepth), u.dofDepthFocusWeight);
  const background = u.dofStageMaxBlurPx.mul(
    depth.sub(u.dofPlaneDepth).sub(u.dofStageStartDepth)
      .div(u.dofStageFullDepth.sub(u.dofStageStartDepth)).saturate(),
  );
  const foreground = u.dofStageForegroundBlurPx.mul(
    tsl.smoothstep(0, 0.5, u.dofPlaneDepth.sub(u.dofStageForegroundStart).sub(depth)),
  );
  const radius1080 = u.dofTiltWeight.mul(mTilt).mul(u.dofTiltMaxBlurPx)
    .add(u.dofStageWeight.mul(background.add(foreground)));
  // screenSize is the drawing-buffer size: the capture target's size during a capture (§11.6).
  const radiusPx = radius1080.mul(tsl.screenSize.y).div(REFERENCE_HEIGHT_PX);

  const direction = tsl.vec2(BLUR_DIRECTION[0], BLUR_DIRECTION[1]);
  const levels = dofLevels(kind).levels;
  const blurs = levels.map((level) =>
    addons.gaussianBlur(sharp, direction, level.sigma, { resolutionScale: level.resolutionScale })
  );
  let color = sharp;
  let previousRadius = 0;
  for (let index = 0; index < blurs.length; index++) {
    const levelRadius = levels[index].radiusPx;
    const t = radiusPx.sub(previousRadius).div(levelRadius - previousRadius).saturate();
    color = tsl.mix(color, blurs[index], t);
    previousRadius = levelRadius;
  }
  const blurred = blurs[blurs.length - 1];
  const bright = tsl.step(0.9, tsl.luminance(blurred.rgb));
  const boost = tsl.mix(1, u.dofHighlightBoost, mTilt.mul(u.dofTiltWeight).mul(bright));
  return { color: tsl.vec4(color.rgb.mul(boost), 1), blurs };
}
