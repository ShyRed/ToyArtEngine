/**
 * The image type every QA-04 tool works on (M03 contract §13.4): 8-bit RGBA pixels, top row first.
 *
 * @module
 */

/** An RGBA8 image, top row first, 4 bytes per pixel. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  /** RGBA8, top row first. */
  readonly rgba: Uint8Array;
}

/** A new opaque image of `width × height` filled with one color. */
export function solidImage(
  width: number,
  height: number,
  color: readonly [number, number, number],
): RgbaImage {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = color[0];
    rgba[i + 1] = color[1];
    rgba[i + 2] = color[2];
    rgba[i + 3] = 255;
  }
  return { width, height, rgba };
}

/** Throws unless `image` has positive integer dimensions and exactly `width × height × 4` bytes. */
export function assertRgbaImage(image: RgbaImage, label: string): void {
  const { width, height, rgba } = image;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error(`${label}: invalid image size ${width} x ${height}`);
  }
  if (rgba.length !== width * height * 4) {
    throw new Error(
      `${label}: expected ${
        width * height * 4
      } RGBA bytes for ${width} x ${height}, got ${rgba.length}`,
    );
  }
}

/** Decode standard base64 (as returned by `__toyart.capturePixels`) into bytes. */
export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
