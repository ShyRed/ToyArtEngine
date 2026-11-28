/**
 * STYLE_BINDINGS part (M03 contract §6.6): vfx.* channels (stream D), bound by the particle system.
 * Stream 0 fixed the channel list; the owning stream edits only this part.
 *
 * @module
 */

import type { StyleBinding } from "../materials/style_binding_type.ts";

/** The channels of this part and what each drives. */
export const VFX_BINDINGS: readonly StyleBinding[] = [
  { channel: "vfx.gravityScale", target: "particles:gravityScale" },
  { channel: "vfx.sizeScale", target: "particles:sizeScale" },
  { channel: "vfx.countScale", target: "particles:countScale" },
];
