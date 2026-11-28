/**
 * PNG decoding for QA-04 baselines (M03 contract §13.4): pure TypeScript with
 * `DecompressionStream`. Supports exactly what captures and baselines use, 8-bit RGB (color type 2)
 * and 8-bit RGBA (color type 6), non-interlaced; anything else throws an error that names the
 * unsupported property. Chunk CRCs are verified.
 *
 * @module
 */

import { concatBytes, crc32, PNG_SIGNATURE, zlibDecompress } from "./png_format.ts";
import type { RgbaImage } from "./rgba_image.ts";

/** Header fields of a PNG (the IHDR chunk). */
interface PngHeader {
  readonly width: number;
  readonly height: number;
  readonly bitDepth: number;
  readonly colorType: number;
  readonly interlace: number;
}

const COLOR_TYPE_NAMES: Readonly<Record<number, string>> = {
  0: "grayscale",
  2: "RGB",
  3: "indexed",
  4: "grayscale + alpha",
  6: "RGBA",
};

function fail(reason: string): never {
  throw new Error(`PNG decode: ${reason} (supported: 8-bit RGB or RGBA, non-interlaced)`);
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) |
    bytes[offset + 3]) >>> 0;
}

function parseHeader(data: Uint8Array): PngHeader {
  if (data.length !== 13) fail(`IHDR has ${data.length} bytes, expected 13`);
  const header = {
    width: readUint32(data, 0),
    height: readUint32(data, 4),
    bitDepth: data[8],
    colorType: data[9],
    interlace: data[12],
  };
  if (header.width < 1 || header.height < 1) fail(`size ${header.width} x ${header.height}`);
  if (header.bitDepth !== 8) fail(`bit depth ${header.bitDepth}`);
  if (header.colorType !== 2 && header.colorType !== 6) {
    fail(`color type ${header.colorType} (${COLOR_TYPE_NAMES[header.colorType] ?? "unknown"})`);
  }
  if (data[10] !== 0 || data[11] !== 0) fail("unknown compression or filter method");
  if (header.interlace !== 0) fail("interlaced (Adam7) image");
  return header;
}

/** Splits the file into its header and the concatenated IDAT data. */
function readChunks(bytes: Uint8Array): { header: PngHeader; idat: Uint8Array } {
  if (bytes.length < 8 || PNG_SIGNATURE.some((value, i) => bytes[i] !== value)) {
    fail("not a PNG file (bad signature)");
  }
  let offset = 8;
  let header: PngHeader | null = null;
  const idat: Uint8Array[] = [];
  let ended = false;
  while (offset + 12 <= bytes.length && !ended) {
    const length = readUint32(bytes, offset);
    const typeAndData = bytes.subarray(offset + 4, offset + 8 + length);
    if (typeAndData.length !== length + 4) fail("truncated chunk");
    const type = String.fromCharCode(...typeAndData.subarray(0, 4));
    const crc = readUint32(bytes, offset + 8 + length);
    if (crc32(typeAndData) !== crc) fail(`CRC mismatch in chunk ${type}`);
    const data = typeAndData.subarray(4);
    if (type === "IHDR") header = parseHeader(data);
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") ended = true;
    offset += 12 + length;
  }
  if (header === null) fail("missing IHDR chunk");
  if (idat.length === 0) fail("missing IDAT chunk");
  return { header, idat: concatBytes(idat) };
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** Undo the per-row filters in place; returns the unfiltered scanlines without filter bytes. */
function unfilter(raw: Uint8Array, header: PngHeader, channels: number): Uint8Array {
  const stride = header.width * channels;
  if (raw.length !== (stride + 1) * header.height) {
    fail(`image data has ${raw.length} bytes, expected ${(stride + 1) * header.height}`);
  }
  const out = new Uint8Array(stride * header.height);
  for (let y = 0; y < header.height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    const prev = row - stride;
    for (let x = 0; x < stride; x++) {
      const value = raw[src + x];
      const left = x >= channels ? out[row + x - channels] : 0;
      const up = y > 0 ? out[prev + x] : 0;
      const upLeft = y > 0 && x >= channels ? out[prev + x - channels] : 0;
      let result: number;
      switch (filter) {
        case 0:
          result = value;
          break;
        case 1:
          result = value + left;
          break;
        case 2:
          result = value + up;
          break;
        case 3:
          result = value + ((left + up) >> 1);
          break;
        case 4:
          result = value + paeth(left, up, upLeft);
          break;
        default:
          fail(`unknown row filter ${filter} in row ${y}`);
      }
      out[row + x] = result & 0xff;
    }
  }
  return out;
}

/** Decode an 8-bit RGB or RGBA, non-interlaced PNG into RGBA8 (RGB gets alpha 255). */
export async function decodePng(bytes: Uint8Array): Promise<RgbaImage> {
  const { header, idat } = readChunks(bytes);
  let raw: Uint8Array;
  try {
    raw = await zlibDecompress(idat);
  } catch (error) {
    fail(`corrupt image data: ${error instanceof Error ? error.message : String(error)}`);
  }
  const channels = header.colorType === 6 ? 4 : 3;
  const pixels = unfilter(raw, header, channels);
  if (channels === 4) return { width: header.width, height: header.height, rgba: pixels };
  const rgba = new Uint8Array(header.width * header.height * 4);
  for (let i = 0, j = 0; i < pixels.length; i += 3, j += 4) {
    rgba[j] = pixels[i];
    rgba[j + 1] = pixels[i + 1];
    rgba[j + 2] = pixels[i + 2];
    rgba[j + 3] = 255;
  }
  return { width: header.width, height: header.height, rgba };
}

/** Read and decode a PNG file. */
export async function readPng(path: string | URL): Promise<RgbaImage> {
  return await decodePng(await Deno.readFile(path));
}
