/**
 * Texture source checks (M04 §11.5): the importer decodes 8-bit RGB/RGBA, non-interlaced PNGs only
 * (anything else is TAE7102 with a re-save fix), and reads the size of JPG/WebP pass-through files
 * and the facts of KTX2 files for the manifest's `TextureMeta`.
 *
 * @module
 */

import { assetsErrors, type TextureMeta } from "@toyart/assets";
import {
  KHR_DF_PRIMARIES_BT709,
  KHR_DF_PRIMARIES_UNSPECIFIED,
  KHR_DF_TRANSFER_SRGB,
  KHR_SUPERCOMPRESSION_BASISLZ,
  read as readKtx2,
} from "ktx-parse";

/** The PNG signature. */
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/** Width and height of an image. */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

/** Big-endian unsigned 32-bit integer at `offset`. */
function uint32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) |
    bytes[offset + 3]) >>> 0;
}

/**
 * Checks a PNG's header (IHDR) and returns its size. Throws TAE7102 for a broken file, palette,
 * grayscale, 16-bit or interlaced PNGs ("re-save as 8-bit RGBA PNG").
 */
export function checkPngSource(bytes: Uint8Array, file: string): ImageSize {
  const fail = (reason: string): never => {
    throw assetsErrors.textureRulesViolated({ file, reason });
  };
  if (bytes.length < 33 || PNG_SIGNATURE.some((value, i) => bytes[i] !== value)) {
    fail("not a PNG file (bad signature)");
  }
  const width = uint32(bytes, 16);
  const height = uint32(bytes, 20);
  const bitDepth = bytes[24];
  const colorType = bytes[25];
  const interlace = bytes[28];
  if (bitDepth !== 8) fail(`${bitDepth}-bit PNG; only 8-bit RGB/RGBA PNGs are decoded`);
  if (colorType !== 2 && colorType !== 6) {
    const kinds: Record<number, string> = { 0: "grayscale", 3: "palette", 4: "grayscale + alpha" };
    fail(
      `${kinds[colorType] ?? `color type ${colorType}`} PNG; only RGB and RGBA PNGs are decoded`,
    );
  }
  if (interlace !== 0) fail("interlaced PNG; only non-interlaced PNGs are decoded");
  if (width === 0 || height === 0) fail("the PNG has no pixels");
  return { width, height };
}

/** Size of a baseline or progressive JPEG (its first SOFn marker), or null. */
export function jpegSize(bytes: Uint8Array): ImageSize | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1];
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 &&
      marker !== 0xcc;
    if (isFrame) {
      return {
        height: (bytes[offset + 5] << 8) | bytes[offset + 6],
        width: (bytes[offset + 7] << 8) | bytes[offset + 8],
      };
    }
    offset += 2 + length;
  }
  return null;
}

/** Size of a WebP file (VP8, VP8L or VP8X chunk), or null. */
export function webpSize(bytes: Uint8Array): ImageSize | null {
  const text = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes.length < 30 || text(0, 4) !== "RIFF" || text(8, 12) !== "WEBP") return null;
  const chunk = text(12, 16);
  if (chunk === "VP8 ") {
    return {
      width: ((bytes[27] << 8) | bytes[26]) & 0x3fff,
      height: ((bytes[29] << 8) | bytes[28]) & 0x3fff,
    };
  }
  if (chunk === "VP8L") {
    const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8X") {
    return {
      width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)),
      height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)),
    };
  }
  return null;
}

/**
 * TextureMeta of a KTX2 file, read from its header and data format descriptor. The runtime reads
 * the color space from the transfer function and the primaries (three's KTX2Loader): only BT.709
 * primaries, or unspecified primaries with a linear transfer, load as the manifest says, so other
 * sources are TAE7102 here instead of failing at load.
 */
export function ktx2Meta(bytes: Uint8Array, file: string): TextureMeta {
  let container;
  try {
    container = readKtx2(bytes);
  } catch (error) {
    throw assetsErrors.textureRulesViolated({
      file,
      reason: `not a readable KTX2 file (${error instanceof Error ? error.message : error})`,
    });
  }
  const transfer = container.dataFormatDescriptor[0]?.transferFunction;
  const primaries = container.dataFormatDescriptor[0]?.colorPrimaries;
  const loadable = primaries === KHR_DF_PRIMARIES_BT709 ||
    (primaries === KHR_DF_PRIMARIES_UNSPECIFIED && transfer !== KHR_DF_TRANSFER_SRGB);
  if (!loadable) {
    throw assetsErrors.textureRulesViolated({
      file,
      reason: `KTX2 color primaries ${primaries} are not BT.709 (sRGB); re-encode it with BT.709 ` +
        "primaries, or commit the PNG and let the importer encode it",
    });
  }
  return {
    width: container.pixelWidth,
    height: Math.max(1, container.pixelHeight),
    colorSpace: transfer === KHR_DF_TRANSFER_SRGB ? "srgb" : "linear",
    mipmaps: container.levels.length > 1,
    format: container.supercompressionScheme === KHR_SUPERCOMPRESSION_BASISLZ
      ? "ktx2-etc1s"
      : "ktx2-uastc",
  };
}
