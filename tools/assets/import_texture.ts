/**
 * Texture import (M04 §11.2 step 5, §11.3, §11.5): PNG → KTX2 with Basis (ETC1S q128 + mipmaps,
 * sRGB for color; UASTC + zstd, linear for normal and data), KTX2 copied, JPG/WebP copied with a
 * TAE7106 warning. Decodes PNGs with the in-repo decoder; the encoder's console output is silenced.
 *
 * @module
 */

import { assetsErrors, type TextureImportSettings, type TextureMeta } from "@toyart/assets";
import type { ToyArtError } from "@toyart/core";
import { encodeToKTX2 } from "ktx2-encoder";
import { decodePng } from "../visual/png_decode.ts";
import { quietEncode } from "./quiet_stdout.ts";
import { checkPngSource, jpegSize, ktx2Meta, webpSize } from "./texture_rules.ts";

/** Texture import defaults (a sidecar's `import` overrides them per key). */
export const DEFAULT_TEXTURE_IMPORT: TextureImportSettings = Object.freeze({
  usage: "color",
  mipmaps: true,
});

/** The resolved settings: the sidecar's keys over the defaults (only texture keys are read). */
export function resolveTextureSettings(
  partial: Partial<TextureImportSettings> | undefined,
): TextureImportSettings {
  return {
    usage: partial?.usage ?? DEFAULT_TEXTURE_IMPORT.usage,
    mipmaps: partial?.mipmaps ?? DEFAULT_TEXTURE_IMPORT.mipmaps,
  };
}

/** Encoder settings for color textures (§11.3). */
export const KTX2_COLOR_OPTIONS = Object.freeze({
  isUASTC: false,
  qualityLevel: 128,
  compressionLevel: 2,
  isSetKTX2SRGBTransferFunc: true,
  isPerceptual: true,
  isYFlip: false,
});

/** Encoder settings for normal and data textures (§11.3). */
export const KTX2_DATA_OPTIONS = Object.freeze({
  isUASTC: true,
  needSupercompression: true,
  isSetKTX2SRGBTransferFunc: false,
  isPerceptual: false,
});

/** The decoder ktx2-encoder calls for every input image. */
async function imageDecoder(bytes: Uint8Array) {
  const image = await decodePng(bytes);
  return { width: image.width, height: image.height, data: image.rgba };
}

/** Encoder settings for color textures of a mesh imported with `textures: "uastc"` (UASTC, sRGB). */
const KTX2_UASTC_COLOR_OPTIONS = Object.freeze({
  ...KTX2_DATA_OPTIONS,
  isSetKTX2SRGBTransferFunc: true,
  isPerceptual: true,
});

/**
 * Encodes a PNG as KTX2: color → ETC1S, sRGB transfer (UASTC + zstd, sRGB with `uastcColor`);
 * normal/data → UASTC + zstd, linear. Throws TAE7102 for PNG kinds the decoder does not read and
 * TAE7104 when the encoder fails.
 */
export async function encodeKtx2(
  png: Uint8Array,
  file: string,
  usage: TextureImportSettings["usage"],
  mipmaps: boolean,
  uastcColor = false,
): Promise<Uint8Array> {
  checkPngSource(png, file);
  const color = usage === "color";
  const options = color
    ? (uastcColor ? KTX2_UASTC_COLOR_OPTIONS : KTX2_COLOR_OPTIONS)
    : KTX2_DATA_OPTIONS;
  return await quietEncode(
    file,
    `ktx2 ${options.isUASTC ? "uastc" : "etc1s"}`,
    () => encodeToKTX2(png, { ...options, generateMipmap: mipmaps, imageDecoder }),
  );
}

/** What a texture import produces: the output bytes, its extension, its meta and warnings. */
export interface TextureImportResult {
  readonly bytes: Uint8Array;
  /** Output extension (".ktx2", ".jpg", ".webp"). */
  readonly extension: string;
  readonly meta: TextureMeta;
  readonly warnings: readonly ToyArtError[];
}

/** Lower-case extension of a file name ("felt-dots.PNG" -> ".png"). */
function extensionOf(file: string): string {
  const base = file.split("/").pop() ?? file;
  const dot = base.lastIndexOf(".");
  return dot < 0 ? "" : base.slice(dot).toLowerCase();
}

/** Imports one texture source (§11.2 step 5). */
export async function importTexture(
  bytes: Uint8Array,
  file: string,
  settings: TextureImportSettings,
): Promise<TextureImportResult> {
  const extension = extensionOf(file);
  if (extension === ".png") {
    const size = checkPngSource(bytes, file);
    const output = await encodeKtx2(bytes, file, settings.usage, settings.mipmaps);
    const meta = ktx2Meta(output, file);
    return { bytes: output, extension: ".ktx2", meta: { ...meta, ...size }, warnings: [] };
  }
  if (extension === ".ktx2") {
    return { bytes, extension, meta: ktx2Meta(bytes, file), warnings: [] };
  }
  if (extension === ".jpg" || extension === ".jpeg" || extension === ".webp") {
    const webp = extension === ".webp";
    const size = webp ? webpSize(bytes) : jpegSize(bytes);
    if (size === null) {
      throw assetsErrors.textureRulesViolated({
        file,
        reason: `not a readable ${webp ? "WebP" : "JPEG"} file`,
      });
    }
    return {
      bytes,
      extension: webp ? ".webp" : ".jpg",
      meta: {
        ...size,
        colorSpace: settings.usage === "color" ? "srgb" : "linear",
        // No mip chain in the file: `mipmaps` means "generate at runtime" (§12.2).
        mipmaps: settings.mipmaps,
        format: webp ? "webp" : "jpg",
      },
      warnings: [
        assetsErrors.fileSkipped({
          file,
          reason: "copied without conversion; the shipping format is KTX2 (PNG sources convert)",
        }),
      ],
    };
  }
  throw assetsErrors.textureRulesViolated({
    file,
    reason: `"${extension}" is not a texture format`,
  });
}
