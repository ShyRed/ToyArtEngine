/**
 * KTX2 top-mip skip (AST-18, M18 contract §11): on a Quality Preset with `textureMipSkip > 0`
 * (`low`: 1) the `texture` loader drops the top `skip` mip levels of a KTX2 texture whose base level
 * is at least {@link MIP_SKIP_MIN_SIZE} px (width or height) and that has at least `skip + 2`
 * levels, before the first upload. The texture's image size becomes the new top level's size, so
 * three uploads only the kept levels and `gpuBytes` counts only them. Pure and three-free.
 *
 * The skip is read at load time: a Quality switch affects textures loaded afterwards.
 *
 * @module
 */

/** Textures below this base size (px, the larger side) keep every level (TUNED, §11). */
export const MIP_SKIP_MIN_SIZE = 512;

/** One mip level of a compressed texture (three's `CompressedTexture.mipmaps` entry). */
export interface MipLevel {
  readonly data: ArrayBufferView;
  readonly width: number;
  readonly height: number;
}

/** What the skip reads and writes of a transcoded KTX2 texture. */
export interface MipSkipTexture {
  mipmaps?: readonly MipLevel[];
  image?: { width: number; height: number } | null;
}

/**
 * How many top levels to drop: `skip` when the base level is at least {@link MIP_SKIP_MIN_SIZE}
 * px and at least `skip + 2` levels exist, else 0.
 */
export function mipLevelsToSkip(
  baseWidth: number,
  baseHeight: number,
  levelCount: number,
  skip: number,
): number {
  const wanted = Math.max(0, Math.floor(skip));
  if (wanted === 0) return 0;
  if (Math.max(baseWidth, baseHeight) < MIP_SKIP_MIN_SIZE) return 0;
  if (levelCount < wanted + 2) return 0;
  return wanted;
}

/**
 * Drops the top levels of `texture` per {@link mipLevelsToSkip} (in place: `mipmaps` and the image
 * size); returns how many it dropped. A texture without mip levels is unchanged.
 */
export function skipTopMips(texture: MipSkipTexture, skip: number): number {
  const levels = texture.mipmaps;
  if (levels === undefined || levels.length === 0) return 0;
  const base = levels[0];
  const dropped = mipLevelsToSkip(base.width, base.height, levels.length, skip);
  if (dropped === 0) return 0;
  const kept = levels.slice(dropped);
  texture.mipmaps = kept;
  if (texture.image !== undefined && texture.image !== null) {
    texture.image.width = kept[0].width;
    texture.image.height = kept[0].height;
  }
  return dropped;
}
