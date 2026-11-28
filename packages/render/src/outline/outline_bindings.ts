/**
 * STYLE_BINDINGS part (M03 contract §6.6): outline.* channels (stream B), bound by the hull outlines and the edge pass.
 * Stream 0 fixed the channel list; the owning stream edits only this part.
 *
 * @module
 */

import type { StyleBinding } from "../materials/style_binding_type.ts";

/** The channels of this part and what each drives. */
export const OUTLINE_BINDINGS: readonly StyleBinding[] = [
  { channel: "outline.enabled", target: "hull:enabled" },
  { channel: "outline.targets=characters", target: "hull:targetWeight.characters" },
  { channel: "outline.targets=interactive", target: "hull:targetWeight.interactive" },
  { channel: "outline.targets=collectibles", target: "hull:targetWeight.collectibles" },
  { channel: "outline.targets=hazards", target: "hull:targetWeight.hazards" },
  { channel: "outline.targets=environment", target: "post:edgeInkWeight" },
  { channel: "outline.widthPx", target: "hull:widthPx" },
  { channel: "outline.opacity", target: "hull:opacity" },
  { channel: "outline.darken", target: "hull:darken" },
  { channel: "outline.chroma", target: "hull:chroma" },
  { channel: "outline.hueDeg", target: "hull:hueDeg" },
  { channel: "outline.playerOpacity", target: "hull:playerOpacity" },
  { channel: "outline.huePull", target: "hull:huePull" },
];
