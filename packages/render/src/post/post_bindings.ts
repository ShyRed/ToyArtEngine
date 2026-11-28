/**
 * STYLE_BINDINGS part (M03 contract §6.6): post.* channels plus the AO tint and strength (stream C), bound by the post pipeline.
 * Stream 0 fixed the channel list; the owning stream edits only this part.
 *
 * @module
 */

import type { StyleBinding } from "../materials/style_binding_type.ts";

/** The channels of this part and what each drives. */
export const POST_BINDINGS: readonly StyleBinding[] = [
  { channel: "palette.aoTint", target: "post:aoTint" },
  { channel: "lighting.shadows.aoStrength", target: "post:aoStrength" },
  { channel: "post.ao.enabled", target: "post:aoEnabled" },
  { channel: "post.ao.radius", target: "post:aoRadius" },
  { channel: "post.ao.intensity", target: "post:aoIntensity" },
  { channel: "post.bloom.enabled", target: "post:bloomEnabled" },
  { channel: "post.bloom.threshold", target: "post:bloomThreshold" },
  { channel: "post.bloom.strength", target: "post:bloomStrength" },
  { channel: "post.bloom.radius", target: "post:bloomRadius" },
  { channel: "post.dof.mode=tiltShift", target: "post:dofModeTiltShift" },
  { channel: "post.dof.mode=stage", target: "post:dofModeStage" },
  { channel: "post.dof.tiltShift.focus=depth", target: "post:dofTiltShiftFocusDepth" },
  { channel: "post.dof.tiltShift.center", target: "post:dofTiltShiftCenter" },
  { channel: "post.dof.tiltShift.band", target: "post:dofTiltShiftBand" },
  { channel: "post.dof.tiltShift.falloff", target: "post:dofTiltShiftFalloff" },
  { channel: "post.dof.tiltShift.maxBlurPx", target: "post:dofTiltShiftMaxBlurPx" },
  { channel: "post.dof.tiltShift.highlightBoost", target: "post:dofTiltShiftHighlightBoost" },
  { channel: "post.dof.stage.startDepth", target: "post:dofStageStartDepth" },
  { channel: "post.dof.stage.fullDepth", target: "post:dofStageFullDepth" },
  { channel: "post.dof.stage.maxBlurPx", target: "post:dofStageMaxBlurPx" },
  { channel: "post.dof.stage.foregroundBlurPx", target: "post:dofStageForegroundBlurPx" },
  { channel: "post.dof.stage.foregroundStart", target: "post:dofStageForegroundStart" },
  { channel: "post.grade.saturation", target: "post:gradeSaturation" },
  { channel: "post.grade.contrast", target: "post:gradeContrast" },
  { channel: "post.grade.lift", target: "post:gradeLift" },
  { channel: "post.grade.liftAmount", target: "post:gradeLiftAmount" },
  { channel: "post.grade.gain", target: "post:gradeGain" },
  { channel: "post.grade.gainAmount", target: "post:gradeGainAmount" },
  { channel: "post.grade.temperature", target: "post:gradeTemperature" },
  { channel: "post.vignette.intensity", target: "post:vignetteIntensity" },
  { channel: "post.vignette.smoothness", target: "post:vignetteSmoothness" },
  { channel: "post.vignette.color", target: "post:vignetteColor" },
  { channel: "post.grain", target: "post:grain" },
];
