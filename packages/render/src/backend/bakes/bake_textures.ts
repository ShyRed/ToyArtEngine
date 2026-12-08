/**
 * Texture Bake textures (M21 contract §11.2, ADR 0126): the neutral 1×1 bake every toy material
 * samples until (or instead of) a real one, the RGBA8 render target a Bake Recipe renders into,
 * and the mipmapped `DataTexture` every baked texture becomes (rendered or from the Generation
 * Cache alike, so a warm load shows exactly the cold pixels).
 *
 * Every bake texture shares type (unsigned byte), filters (trilinear) and wrapping (repeat): a
 * `TextureNode`'s cache key reads type and filters, so swapping one bake for another, or for the
 * neutral one, is a binding change and never a new pipeline (invariant I2).
 *
 * Channels: R albedo variation (0.5 = none), G/B the height gradient in tangent space (0.5 = flat),
 * A cavity (1 = open). {@link BAKE_NEUTRAL_BYTE} encodes 0.5.
 *
 * @module
 */

import type { RenderTarget, Texture, ThreeModule } from "../three_types.ts";

/** The byte that encodes the neutral 0.5 of the R, G and B channels. */
export const BAKE_NEUTRAL_BYTE = 128;
/** {@link BAKE_NEUTRAL_BYTE} as the shader reads it (so a neutral texel decodes to exactly 0). */
export const BAKE_NEUTRAL_VALUE = BAKE_NEUTRAL_BYTE / 255;

/** The three.js members bakes use beyond the shared types (absent in recording stand-ins). */
export interface BakeThree {
  readonly DataTexture: new (
    data: Uint8Array,
    width: number,
    height: number,
    format?: number,
    type?: number,
  ) => BakeTexture;
  readonly RenderTarget: new (
    width: number,
    height: number,
    options?: Record<string, unknown>,
  ) => RenderTarget;
  readonly RGBAFormat: number;
  readonly UnsignedByteType: number;
  readonly LinearFilter: number;
  readonly LinearMipmapLinearFilter: number;
  readonly RepeatWrapping: number;
  readonly NoColorSpace: string;
}

/** A bake texture as this module configures it. */
export interface BakeTexture extends Texture {
  generateMipmaps: boolean;
  minFilter: number;
  magFilter: number;
  wrapS: number;
  wrapT: number;
  anisotropy: number;
  flipY: boolean;
  name: string;
}

/** GPU bytes of a square RGBA8 bake of `sizePx` with its full mip chain (4/3 of mip 0). */
export function bakeGpuBytes(sizePx: number): number {
  return Math.ceil((sizePx * sizePx * 4 * 4) / 3);
}

const neutralByModule = new WeakMap<object, BakeTexture>();

/** The shared neutral 1×1 bake of a three module (created once, never disposed). */
export function neutralBakeTexture(three: ThreeModule): BakeTexture {
  const cached = neutralByModule.get(three);
  if (cached !== undefined) return cached;
  const pixel = Uint8Array.of(BAKE_NEUTRAL_BYTE, BAKE_NEUTRAL_BYTE, BAKE_NEUTRAL_BYTE, 255);
  const texture = bakeDataTexture(three, pixel, 1, "bake:neutral");
  neutralByModule.set(three, texture);
  return texture;
}

/** A mipmapped, repeating RGBA8 texture of `pixels` (`sizePx`² × 4 bytes, row 0 first). */
export function bakeDataTexture(
  three: ThreeModule,
  pixels: Uint8Array,
  sizePx: number,
  name: string,
): BakeTexture {
  const t = three as unknown as BakeThree;
  const texture = new t.DataTexture(pixels, sizePx, sizePx, t.RGBAFormat, t.UnsignedByteType);
  configure(t, texture);
  texture.name = name;
  texture.needsUpdate = true;
  return texture;
}

/** The RGBA8 target a Bake Recipe renders into (no depth, no mips: it is read back). */
export function createBakeTarget(three: ThreeModule, sizePx: number): RenderTarget {
  const t = three as unknown as BakeThree;
  return new t.RenderTarget(sizePx, sizePx, {
    type: t.UnsignedByteType,
    format: t.RGBAFormat,
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: t.LinearFilter,
    magFilter: t.LinearFilter,
  });
}

/** Trilinear filters, repeat wrapping, no colour space, no flip (every bake alike). */
function configure(t: BakeThree, texture: BakeTexture): void {
  texture.generateMipmaps = true;
  texture.minFilter = t.LinearMipmapLinearFilter;
  texture.magFilter = t.LinearFilter;
  texture.wrapS = t.RepeatWrapping;
  texture.wrapT = t.RepeatWrapping;
  texture.anisotropy = 4;
  texture.flipY = false;
  texture.colorSpace = t.NoColorSpace;
}

/**
 * Tightly packed RGBA8 rows from a readback (WebGPU pads rows to 256 bytes; bake sizes are
 * multiples of 64, so padding never happens, but a padded buffer is still repacked).
 */
export function packedPixels(data: ArrayBufferView, sizePx: number): Uint8Array | null {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const row = sizePx * 4;
  if (bytes.length === row * sizePx) return bytes.slice();
  const stride = Math.floor(bytes.length / sizePx);
  if (stride < row) return null;
  const out = new Uint8Array(row * sizePx);
  for (let y = 0; y < sizePx; y++) out.set(bytes.subarray(y * stride, y * stride + row), y * row);
  return out;
}
