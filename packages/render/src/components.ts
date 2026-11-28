/**
 * Render Components (three-free, registered in headless Games too): `mesh`, `camera`, `light`.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";
import { MATERIAL_FAMILIES } from "@toyart/style";

/** A procedural toy shape drawn with the Style Preset's toon material. */
export const Mesh = defineComponent("mesh", {
  doc: "A procedural toy shape drawn with the Style Preset's toon material.",
  fields: {
    shape: field.enum(["roundedBox", "box", "sphere", "capsule", "cylinder", "cone", "torus"], {
      doc: "Fits the bounding box `size`; torus lies in XZ, tube diameter = size.y.",
    }),
    size: field.vec3({
      default: { x: 1, y: 1, z: 1 },
      unit: "m",
      doc: "Bounding size, multiplied by transform.scale.",
    }),
    cornerRadius: field.number({
      default: 0.08,
      min: 0,
      unit: "m",
      doc: "roundedBox corners, cylinder bevel.",
    }),
    color: field.color({ default: "cream", doc: "Palette slot id (preferred) or #RRGGBB." }),
    family: field.enum(MATERIAL_FAMILIES, { default: "vinyl" }),
    offset: field.object({
      position: field.vec3({ unit: "m" }),
      rotationDeg: field.vec3({ unit: "deg", doc: "Euler XYZ, tween-friendly." }),
      scale: field.vec3({ default: { x: 1, y: 1, z: 1 } }),
    }, {
      doc:
        "Visual-only offset on top of transform (bob, spin, squash). Never read by gameplay or physics.",
    }),
    castShadow: field.boolean({ default: true }),
    receiveShadow: field.boolean({ default: true }),
    layer: field.enum(["props", "decor", "editor", "debug"], {
      doc: "Culling distance class (decor 60 m, props 150 m); editor/debug hidden in Play Mode.",
    }),
  },
});

/**
 * The view. `rig` picks the Camera Rig (`auto` follows the Perspective); the three-quarter rig takes
 * pitch, FOV, distance and springs from style.camera, the others from CAMERA_RIG_DEFAULTS and
 * `rigSettings` (M02 contract §8.1). Yaw, pitch, zoom, trauma and zoom punch are written only in
 * Tick phases (invariant P9).
 */
export const Camera = defineComponent("camera", {
  doc:
    "The view. rig picks the Camera Rig (auto follows the Perspective); the three-quarter rig reads style.camera, the others CAMERA_RIG_DEFAULTS and rigSettings.",
  fields: {
    follow: field.entity({
      doc:
        "Entity to follow (aim point = its position + style.camera.targetHeight). Null: aim at this Entity's transform, else the origin.",
    }),
    zoom: field.number({ default: 1, min: 0.5, max: 2, doc: "Multiplies style.camera.distance." }),
    yawDeg: field.number({ unit: "deg", doc: "Added to style.camera.yawDeg." }),
    active: field.boolean({
      default: true,
      doc:
        "Among active cameras the highest priority is used, then the lowest id; ties at the top priority log TAE2003.",
    }),
    rig: field.enum(["auto", "threeQuarter", "sideScroller", "follow", "orbit", "free"], {
      doc:
        "auto: sideScroller -> sideScroller, topDown and full3d -> threeQuarter (M01 behaviour, from the perspective Resource). follow/orbit/free are opt-in.",
    }),
    pitchDeg: field.number({
      unit: "deg",
      doc:
        "Added to the rig's default pitch; follow/orbit/free clamp the total to the effective pitch limits (rigSettings or the rig defaults).",
    }),
    priority: field.integer({
      default: 0,
      doc:
        "Among active cameras the highest priority wins, then the lowest id. Camera zones use it.",
    }),
    collision: field.boolean({
      default: true,
      doc: "follow/orbit: pull in when geometry is between target and camera (sphere cast).",
    }),
    lookInput: field.boolean({
      doc:
        "engine.cameraControl turns the look Axis into yawDeg/pitchDeg (and the zoom Axis into zoom) for this camera while it is used.",
    }),
    trauma: field.number({
      default: 0,
      min: 0,
      max: 1,
      doc:
        "Screen shake amount. Add to it from gameplay; engine.cameraControl decays it (3.4 per second).",
    }),
    zoomPunch: field.number({
      default: 0,
      min: 0,
      max: 1,
      doc:
        "Zoom punch amount (a quick push-in on impacts). Add to it from gameplay; engine.cameraControl decays it (4 per second); render narrows the FOV by zoomPunchFovScale.",
    }),
    bounds: field.optional(
      field.object({ min: field.vec3({ unit: "m" }), max: field.vec3({ unit: "m" }) }, {
        doc: "sideScroller: the view is clamped to these level bounds (soft stop 0.5 s).",
      }),
    ),
    rigSettings: field.optional(
      field.object({
        distance: field.number({
          default: 6,
          min: 0.5,
          max: 100,
          unit: "m",
          doc: "follow/orbit: distance at zoom 1.",
        }),
        minPitchDeg: field.number({ default: -20, min: -89, max: 89, unit: "deg" }),
        maxPitchDeg: field.number({ default: 60, min: -89, max: 89, unit: "deg" }),
        stiffness: field.number({
          default: 120,
          min: 0,
          doc: "follow: aim spring stiffness (mass 1).",
        }),
        damping: field.number({ default: 20, min: 0, doc: "follow: aim spring damping." }),
      }, {
        doc:
          "follow/orbit/free overrides (REN-03); absent = CAMERA_RIG_DEFAULTS of the rig. free uses only the pitch limits.",
      }),
    ),
    blendSeconds: field.number({
      default: 0.5,
      min: 0,
      unit: "s",
      doc:
        "Blend into this camera when it becomes the used camera or changes rig (REN-06 default 0.5 s).",
    }),
  },
});

/** A local point or spot light. */
export const Light = defineComponent("light", {
  doc:
    "Local point or spot light. Key, hemisphere and ambient light come from the Style Preset. Nearest N to the camera target are lit (Quality Preset: low 1, medium 4, high 8).",
  fields: {
    kind: field.enum(["point", "spot"]),
    color: field.color({ default: "#FFD9A0" }),
    intensity: field.number({ default: 5, min: 0 }),
    range: field.number({ default: 6, min: 0, unit: "m" }),
    angleDeg: field.number({
      default: 45,
      min: 1,
      max: 89,
      unit: "deg",
      doc: "Spot cone half-angle.",
    }),
    castShadow: field.boolean(),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    mesh: ComponentData<typeof Mesh>;
    camera: ComponentData<typeof Camera>;
    light: ComponentData<typeof Light>;
  }
}
