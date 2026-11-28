/**
 * Per-float lookup tables over the Style Vector layout (M03 contract §4.1), built once at module
 * load so the blend loops (`lerpMasked`, `weightedMean`, `lerpVectors`) and the layer stack read
 * typed arrays instead of channel objects in hot paths.
 *
 * @module
 */

import type { PaletteKey } from "../style_color.ts";
import { PALETTE_KEYS } from "../style_color.ts";
import { STYLE_CHANNEL_SOURCES, STYLE_LAYOUT, styleChannel } from "./style_layout.ts";

/** Float kind codes of {@link FLOAT_KIND}. */
export const KIND_SCALAR = 0;
/** Degrees; shortest-path lerp and circular mean. */
export const KIND_ANGLE = 1;
/** One OKLab component of a color channel. */
export const KIND_COLOR = 2;
/** A 0..1 weight (boolean, enum member, list member). */
export const KIND_WEIGHT = 3;

const KIND_CODES = {
  scalar: KIND_SCALAR,
  angle: KIND_ANGLE,
  color: KIND_COLOR,
  weight: KIND_WEIGHT,
};

/** Branch-local variant paths, in first-seen order ("post.dof.tiltShift", "post.dof.stage"). */
export const BRANCHES: readonly string[] = Object.freeze(
  [...new Set(STYLE_LAYOUT.channels.flatMap((c) => (c.branch === undefined ? [] : [c.branch])))],
);

/** Kind code per float of the Style Vector. */
export const FLOAT_KIND: Readonly<Uint8Array> = new Uint8Array(STYLE_LAYOUT.size);

/** Branch per float: 0 = not branch-local, else 1 + index into {@link BRANCHES}. */
export const FLOAT_BRANCH: Readonly<Uint8Array> = new Uint8Array(STYLE_LAYOUT.size);

/** Offset of the variant tag weight that activates each branch (`post.dof.mode=<case>`). */
export const BRANCH_TAG_OFFSET: Readonly<Int32Array> = new Int32Array(BRANCHES.length);

/** Offset of each StyleColor channel, aligned with `STYLE_LAYOUT.colorRefs`. */
export const COLOR_REF_OFFSETS: Readonly<Int32Array> = new Int32Array(
  STYLE_LAYOUT.colorRefs.map((path) => styleChannel(path)),
);

/** Offset of the `palette.<key>` color channel of each PaletteKey. */
export const PALETTE_KEY_OFFSETS: Readonly<Record<PaletteKey, number>> = Object.freeze(
  Object.fromEntries(PALETTE_KEYS.map((key) => [key, styleChannel(`palette.${key}`)])) as Record<
    PaletteKey,
    number
  >,
);

/** True for floats that belong to a StyleColor channel (resolved per contributor, §4.3). */
export const FLOAT_IS_COLOR_REF: Readonly<Uint8Array> = new Uint8Array(STYLE_LAYOUT.size);

function buildTables(): void {
  const kinds = FLOAT_KIND as Uint8Array;
  const branches = FLOAT_BRANCH as Uint8Array;
  const tags = BRANCH_TAG_OFFSET as Int32Array;
  for (const source of STYLE_CHANNEL_SOURCES) {
    const { channel } = source;
    const width = channel.kind === "color" ? 3 : 1;
    const branch = channel.branch === undefined ? 0 : 1 + BRANCHES.indexOf(channel.branch);
    for (let i = 0; i < width; i++) {
      kinds[channel.offset + i] = KIND_CODES[channel.kind];
      branches[channel.offset + i] = branch;
    }
    if (branch > 0 && source.variantCase !== undefined) {
      const { segments, tag, name } = source.variantCase;
      tags[branch - 1] = styleChannel(`${segments.join(".")}.${tag}=${name}`);
    }
  }
  const refs = FLOAT_IS_COLOR_REF as Uint8Array;
  for (const offset of COLOR_REF_OFFSETS) refs.fill(1, offset, offset + 3);
}

buildTables();
