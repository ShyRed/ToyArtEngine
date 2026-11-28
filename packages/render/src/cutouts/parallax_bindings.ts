/**
 * STYLE_BINDINGS part (M03 contract §6.6): parallax.* channels (stream D), bound by the Parallax Layer material uniforms.
 * Stream 0 fixed the channel list; the owning stream edits only this part.
 *
 * @module
 */

import type { StyleBinding } from "../materials/style_binding_type.ts";

/** The channels of this part and what each drives. */
export const PARALLAX_BINDINGS: readonly StyleBinding[] = [
  { channel: "parallax.l0.tint", target: "material:parallax.l0.tint" },
  { channel: "parallax.l0.lightness", target: "material:parallax.l0.lightness" },
  { channel: "parallax.l0.contrast", target: "material:parallax.l0.contrast" },
  { channel: "parallax.l1.tint", target: "material:parallax.l1.tint" },
  { channel: "parallax.l1.lightness", target: "material:parallax.l1.lightness" },
  { channel: "parallax.l1.contrast", target: "material:parallax.l1.contrast" },
  { channel: "parallax.l2.tint", target: "material:parallax.l2.tint" },
  { channel: "parallax.l2.lightness", target: "material:parallax.l2.lightness" },
  { channel: "parallax.l2.contrast", target: "material:parallax.l2.contrast" },
  { channel: "parallax.l3.tint", target: "material:parallax.l3.tint" },
  { channel: "parallax.l3.lightness", target: "material:parallax.l3.lightness" },
  { channel: "parallax.l3.contrast", target: "material:parallax.l3.contrast" },
  { channel: "parallax.l4.tint", target: "material:parallax.l4.tint" },
  { channel: "parallax.l4.lightness", target: "material:parallax.l4.lightness" },
  { channel: "parallax.l4.contrast", target: "material:parallax.l4.contrast" },
  { channel: "parallax.l5.tint", target: "material:parallax.l5.tint" },
  { channel: "parallax.l5.lightness", target: "material:parallax.l5.lightness" },
  { channel: "parallax.l5.contrast", target: "material:parallax.l5.contrast" },
];
