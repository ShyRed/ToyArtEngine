/**
 * Render Component `camera` (three-free).
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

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
      runtime: true,
      doc:
        "State: screen shake amount. Add to it from gameplay; engine.cameraControl decays it (3.4 per second).",
    }),
    zoomPunch: field.number({
      default: 0,
      min: 0,
      max: 1,
      runtime: true,
      doc:
        "State: zoom punch amount (a quick push-in on impacts). Add to it from gameplay; engine.cameraControl decays it (4 per second); render narrows the FOV by zoomPunchFovScale.",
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

declare module "@toyart/core" {
  interface ComponentTypes {
    camera: ComponentData<typeof Camera>;
  }
}
