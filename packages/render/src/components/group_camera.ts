/**
 * Render Components `groupCamera` and `groupCameraTarget` (M20 contract §8.1): a camera that frames
 * every Local Player (and companions) with the threeQuarter or sideScroller rig, pulling back up
 * to `maxDistance` and then keeping the group in frame. Authored, persisted, version 1.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Frames every Local Player (and `groupCameraTarget` Entities) with this camera. */
export const GroupCamera = defineComponent("groupCamera", {
  doc:
    "Frames every Local Player (and groupCameraTarget Entities) with this camera: pull back up to maxDistance, then keep in frame.",
  fields: {
    /** Closest camera distance in metres (one Player stays at the rig's distance × zoom when larger). */
    minDistance: field.number({ default: 0, min: 0, unit: "m" }),
    /** The zoom-out limit in metres; 0 = the rig's distance × 1.8 (GROUP_CAMERA_DEFAULTS.maxDistanceScale). */
    maxDistance: field.number({ default: 0, min: 0, unit: "m" }),
    /** Screen-space margin kept around every target, as a fraction of the half view (0–0.45). */
    margin: field.number({ default: 0.18, min: 0, max: 0.45 }),
    /** What happens at the limit. */
    keepInFrame: field.enum(["push", "catchUp"], { default: "push" }),
    /** Seconds a Player may stay outside the frame before catchUp respawns them. */
    catchUpSeconds: field.number({ default: 1, min: 0, max: 10, unit: "s" }),
    /** Direction of progress for choosing who stays framed at the limit; zero = none (lowest slot wins). */
    progress: field.vec3({ default: { x: 0, y: 0, z: 0 } }),
  },
});

/** A companion the Group Camera keeps in frame besides the Player Characters. */
export const GroupCameraTarget = defineComponent("groupCameraTarget", {
  doc: "A companion the Group Camera keeps in frame besides the Player Characters.",
  fields: { weight: field.number({ default: 1, min: 0, max: 4 }) },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    groupCamera: ComponentData<typeof GroupCamera>;
    groupCameraTarget: ComponentData<typeof GroupCameraTarget>;
  }
}
