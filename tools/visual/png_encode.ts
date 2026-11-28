/**
 * PNG encoding for QA-04 artifacts (M03 contract §13.4: `expected`, `actual`, `diff` and
 * `compare.png`, local baselines). Pure TypeScript with `CompressionStream`, so it runs in Deno
 * without a canvas (render's `encodePng` needs `OffscreenCanvas`). Writes 8-bit RGBA (color type
 * 6) or RGB (color type 2), non-interlaced, every row with the Sub filter.
 *
 * @module
 */

import { concatBytes, crc32, PNG_SIGNATURE, zlibCompress } from "./png_format.ts";
import { assertRgbaImage, type RgbaImage } from "./rgba_image.ts";

/** Options of {@link encodePng}. */
export interface EncodePngOptions {
  /** "rgba" (default) keeps alpha; "rgb" drops it (captures are opaque). */
  readonly colorType?: "rgba" | "rgb";
}

function uint32(value: number): Uint8Array {
  return new Uint8Array([
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]);
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeAndData = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) typeAndData[i] = type.charCodeAt(i);
  typeAndData.set(data, 4);
  return concatBytes([uint32(data.length), typeAndData, uint32(crc32(typeAndData))]);
}

/** Encode an RGBA8 image as a PNG file. */
export async function encodePng(
  image: RgbaImage,
  options: EncodePngOptions = {},
): Promise<Uint8Array> {
  assertRgbaImage(image, "PNG encode");
  const channels = options.colorType === "rgb" ? 3 : 4;
  const { width, height, rgba } = image;
  const stride = width * channels;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const out = y * (stride + 1);
    raw[out] = 1; // Sub filter
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dst = out + 1 + x * channels;
      for (let c = 0; c < channels; c++) {
        const left = x > 0 ? rgba[src - 4 + c] : 0;
        raw[dst + c] = (rgba[src + c] - left) & 0xff;
      }
    }
  }
  const header = new Uint8Array(13);
  header.set(uint32(width), 0);
  header.set(uint32(height), 4);
  header[8] = 8; // bit depth
  header[9] = channels === 4 ? 6 : 2; // color type
  return concatBytes([
    PNG_SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", await zlibCompress(raw)),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

/** Encode `image` and write it to `path` (parent folders must exist). */
export async function writePng(path: string | URL, image: RgbaImage): Promise<void> {
  await Deno.writeFile(path, await encodePng(image));
}
