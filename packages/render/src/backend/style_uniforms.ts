/**
 * Style uniforms of one backend (M03 contract §6.6, invariants U2 and U11): the Frame's interpolated
 * Style and Palette Vectors, and the shared toy uniforms written from them.
 *
 * `upload(style, alpha)` lerps `previousVector → vector` (and the Palette Vector's `previous →
 * values`) by the Frame alpha into reused `Float64Array`s (shortest path for angle channels, OKLab
 * for colors), converts the bound colors to linear sRGB in place and assigns every bound uniform's
 * `.value`, then sets the group's `needsUpdate` once. When the style version, the Frame alpha and
 * the previous vectors leave the interpolated values unchanged, it returns at once. Nothing here
 * allocates per Frame, builds a node or touches a material.
 *
 * The shared uniforms are exactly the `uniform:` targets of `STYLE_BINDINGS`; every other bound
 * channel is read from {@link StyleUniforms.frameVector} by its consumer (materials, lights, hulls,
 * blob shadows, post, sky, rigs), which writes its own uniform or light property.
 *
 * @module
 */

import { STYLE_LAYOUT, styleChannel, type StyleState } from "@toyart/style";
import { STYLE_BINDINGS } from "../materials/style_bindings.ts";
import { oklabToLinearColor } from "./color_math.ts";
import type { StyleUniformsApi } from "./seams.ts";
import {
  createToySharedUniforms,
  normalizeToBrightestChannel,
  type ToySharedUniforms,
} from "./materials/toy_uniforms.ts";
import type { Color, ThreeModule, TslUniform } from "./three_types.ts";

/** Writes the OKLab triple at `vector[offset..offset+2]` into `color` as linear sRGB (clamped ≥ 0). */
export function writeLinearColor(
  vector: Readonly<Float64Array>,
  offset: number,
  color: Color,
): void {
  oklabToLinearColor(vector, offset, color);
}

/**
 * The shared uniform a `uniform:` binding target names (`"uniform:toonMix"`,
 * `"uniform:bandThresholds[2]"`), or undefined.
 */
export function sharedUniformFor(
  shared: ToySharedUniforms,
  target: string,
): TslUniform<number> | TslUniform<Color> | undefined {
  const match = /^uniform:(\w+)(?:\[(\d+)\])?$/.exec(target);
  if (match === null) return undefined;
  if (!Object.hasOwn(shared, match[1]) || match[1] === "group") return undefined;
  const member = (shared as unknown as Record<string, unknown>)[match[1]];
  if (match[2] !== undefined) {
    return Array.isArray(member) ? member[Number(match[2])] : undefined;
  }
  return Array.isArray(member) ? undefined : member as TslUniform<number> | TslUniform<Color>;
}

interface ScalarBinding {
  readonly offset: number;
  readonly uniform: TslUniform<number>;
  /** Smallest value written (softness uniforms must stay above 0). */
  readonly min: number;
}

interface ColorBinding {
  readonly offset: number;
  readonly uniform: TslUniform<Color>;
  readonly normalize: boolean;
}

/** Uniforms that must stay strictly positive (smoothstep edges). */
const FLOORED: Readonly<Record<string, number>> = {
  "uniform:bandSoftness": 1e-4,
  "uniform:specularSoftness": 1e-4,
};

function arraysEqual(a: Readonly<Float64Array>, b: Readonly<Float64Array>): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
}

/** Floats per Style Vector: 1 at the first float of every angle channel. */
const ANGLE_FLOATS: Uint8Array = (() => {
  const kinds = new Uint8Array(STYLE_LAYOUT.size);
  for (const channel of STYLE_LAYOUT.channels) {
    if (channel.kind === "angle") kinds[channel.offset] = 1;
  }
  return kinds;
})();

/** The style uniforms of one backend (see the module doc). */
export class StyleUniforms implements StyleUniformsApi {
  readonly shared: ToySharedUniforms;
  readonly frameVector: Float64Array = new Float64Array(STYLE_LAYOUT.size);
  #framePalette: Float64Array = new Float64Array(0);
  readonly #scalars: ScalarBinding[] = [];
  readonly #colors: ColorBinding[] = [];
  readonly #lastPrevious: Float64Array = new Float64Array(STYLE_LAYOUT.size);
  #lastPalettePrevious: Float64Array = new Float64Array(0);
  #lastVersion = -1;
  #lastLayoutVersion = -1;
  #lastAlpha = Number.NaN;
  #lastPalette: unknown = null;
  #settled = false;
  #revision = 0;

  constructor(three: ThreeModule) {
    this.shared = createToySharedUniforms(three);
    for (const binding of STYLE_BINDINGS) {
      if (!binding.target.startsWith("uniform:")) continue;
      const uniform = sharedUniformFor(this.shared, binding.target);
      if (uniform === undefined) {
        throw new Error(`style_uniforms: no shared uniform for ${binding.target}`);
      }
      const offset = styleChannel(binding.channel);
      if (typeof uniform.value === "number") {
        this.#scalars.push({
          offset,
          uniform: uniform as TslUniform<number>,
          min: FLOORED[binding.target] ?? -Infinity,
        });
      } else {
        this.#colors.push({
          offset,
          uniform: uniform as TslUniform<Color>,
          normalize: binding.target === "uniform:shadowTint",
        });
      }
    }
  }

  /** The Frame's interpolated Palette Vector (3 OKLab floats per slot, `paletteVector` indices). */
  get framePalette(): Readonly<Float64Array> {
    return this.#framePalette;
  }

  /** Increments every time {@link upload} wrote new values (consumers skip unchanged Frames). */
  get revision(): number {
    return this.#revision;
  }

  upload(style: StyleState, alpha: number): void {
    const t = Math.min(1, Math.max(0, alpha));
    const palette = style.paletteVector;
    const unchanged = style.version === this.#lastVersion &&
      style.layoutVersion === this.#lastLayoutVersion && palette === this.#lastPalette &&
      (t === this.#lastAlpha || this.#settled) &&
      arraysEqual(style.previousVector, this.#lastPrevious) &&
      arraysEqual(palette.previous, this.#lastPalettePrevious);
    if (unchanged) return;

    // Lerps inline: a double passed to a non-inlined call is boxed (U11).
    const frame = this.frameVector;
    const from = style.previousVector;
    const to = style.vector;
    for (let index = 0; index < frame.length; index++) {
      let delta = to[index] - from[index];
      if (ANGLE_FLOATS[index] === 1) delta = ((((delta + 180) % 360) + 360) % 360) - 180;
      frame[index] = from[index] + delta * t;
    }
    if (this.#framePalette.length !== palette.values.length) {
      // Only when the slot set changed (layoutVersion): not a per-Frame allocation.
      this.#framePalette = new Float64Array(palette.values.length);
      this.#lastPalettePrevious = new Float64Array(palette.values.length);
    }
    const framePalette = this.#framePalette;
    const paletteFrom = palette.previous;
    const paletteTo = palette.values;
    for (let index = 0; index < framePalette.length; index++) {
      framePalette[index] = paletteFrom[index] + (paletteTo[index] - paletteFrom[index]) * t;
    }

    const vector = this.frameVector;
    const scalars = this.#scalars;
    for (let index = 0; index < scalars.length; index++) {
      const binding = scalars[index];
      binding.uniform.value = Math.max(vector[binding.offset], binding.min);
    }
    const colors = this.#colors;
    for (let index = 0; index < colors.length; index++) {
      const binding = colors[index];
      writeLinearColor(vector, binding.offset, binding.uniform.value);
      if (binding.normalize) normalizeToBrightestChannel(binding.uniform.value);
    }
    this.shared.group.needsUpdate = true;

    this.#lastVersion = style.version;
    this.#lastLayoutVersion = style.layoutVersion;
    this.#lastAlpha = t;
    this.#lastPalette = palette;
    this.#lastPrevious.set(style.previousVector);
    this.#lastPalettePrevious.set(palette.previous);
    this.#settled = arraysEqual(style.previousVector, style.vector) &&
      arraysEqual(palette.previous, palette.values);
    this.#revision++;
  }

  /** Writes `toyart_tickTime` (seconds of Tick time: `(tick + alpha) · fixedDelta`). */
  setTickTime(seconds: number): void {
    if (this.shared.tickTime.value === seconds) return;
    this.shared.tickTime.value = seconds;
    this.shared.group.needsUpdate = true;
  }
}
