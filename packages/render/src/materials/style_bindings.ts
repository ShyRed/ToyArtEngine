/**
 * Style uniform bindings (M03 contract §6.6): every Style Vector channel render consumes, and what
 * it drives. Pure; exported for tests. The list is the concatenation of the per-area part files,
 * so each stream edits only its own part:
 *
 * - `materials/material_bindings.ts` (B): palette, lighting, shading, materials, rim
 * - `outline/outline_bindings.ts` (B), `post/post_bindings.ts` (C), `sky/sky_bindings.ts` (C),
 *   `camera/camera_bindings.ts` (C), `cutouts/parallax_bindings.ts` (D),
 *   `particles/vfx_bindings.ts` (D)
 *
 * @module
 */

import { CAMERA_BINDINGS } from "../camera/camera_bindings.ts";
import { PARALLAX_BINDINGS } from "../cutouts/parallax_bindings.ts";
import { OUTLINE_BINDINGS } from "../outline/outline_bindings.ts";
import { VFX_BINDINGS } from "../particles/vfx_bindings.ts";
import { POST_BINDINGS } from "../post/post_bindings.ts";
import { SKY_BINDINGS } from "../sky/sky_bindings.ts";
import { MATERIAL_BINDINGS } from "./material_bindings.ts";
import type { StyleBinding } from "./style_binding_type.ts";

export type { StyleBinding } from "./style_binding_type.ts";
export { STYLE_CHANNELS_UNUSED_IN_M03 } from "./unused_channels.ts";

/** Every Style Vector channel render consumes, and what it drives. */
export const STYLE_BINDINGS: readonly StyleBinding[] = /* @__PURE__ */ Object.freeze([
  ...MATERIAL_BINDINGS,
  ...OUTLINE_BINDINGS,
  ...POST_BINDINGS,
  ...SKY_BINDINGS,
  ...CAMERA_BINDINGS,
  ...PARALLAX_BINDINGS,
  ...VFX_BINDINGS,
]);

/** The Style Preset sections whose channels must all be bound or listed as unused (§6.6). */
export const RENDER_FACING_SECTIONS: readonly string[] = [
  "palette",
  "lighting",
  "shading",
  "materials",
  "outline",
  "rim",
  "post",
  "sky",
  "fog",
  "parallax",
  "camera",
  "vfx",
];
