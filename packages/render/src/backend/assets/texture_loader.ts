/**
 * The `texture` Asset loader (AST-04, M04 §12.2): KTX2 through `KTX2Loader` (`detectSupport` once,
 * after renderer init), PNG, JPG and WebP through an `ImageBitmap` decode. The color space comes
 * from the manifest's `meta.colorSpace`; a KTX2 file whose DFD disagrees fails with TAE7003. Non-KTX2
 * textures generate mipmaps when `meta.mipmaps`; filtering is always linear (no pixel art). glTF UV
 * convention: `flipY` false. Since M18 (§11) a KTX2 texture loses its top `textureMipSkip` levels
 * on `low` (`mip_skip.ts`; read at load time), and `gpuBytes` counts the kept levels.
 *
 * Implementation note: decoding PNG/JPG/WebP from the bytes the registry fetched goes through
 * `createImageBitmap(blob)` directly (what `ImageBitmapLoader` does after its own fetch), so the
 * registry's source and hash check stay the only fetch.
 *
 * @module
 */

import {
  type AssetLoader,
  type AssetManifestEntry,
  assetsErrors,
  type TextureMeta,
} from "@toyart/assets";
import type { Texture } from "../three_types.ts";
import { type LoadedTexture, skinningThree } from "../three_types_skinning.ts";
import type { GltfAddons } from "./load_gltf_addons.ts";
import type { RenderAssetContextSource } from "./mesh_loader.ts";
import { type MipSkipTexture, skipTopMips } from "./mip_skip.ts";

/** Decodes image bytes (PNG, JPG, WebP) into something three can upload (test seam). */
export type ImageDecoder = (bytes: ArrayBuffer, mimeType: string) => Promise<ImageLike>;

/** A decoded image (an `ImageBitmap` in browsers). */
export interface ImageLike {
  readonly width: number;
  readonly height: number;
}

/** The browser decoder: `createImageBitmap` without flip, premultiply or color conversion. */
export const browserImageDecoder: ImageDecoder = (bytes, mimeType) =>
  createImageBitmap(new Blob([bytes], { type: mimeType }), {
    imageOrientation: "none",
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });

/** The MIME type of a texture file, by its manifest `meta.format` or file extension. */
export function textureMimeType(entry: AssetManifestEntry): string {
  const format = (entry.meta as Partial<TextureMeta> | undefined)?.format;
  const extension = entry.file.slice(entry.file.lastIndexOf(".") + 1).toLowerCase();
  if (format?.startsWith("ktx2") || extension === "ktx2") return "image/ktx2";
  if (format === "jpg" || extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (format === "webp" || extension === "webp") return "image/webp";
  return "image/png";
}

/** The `texture` loader of one registry. */
export function createTextureLoader(
  context: RenderAssetContextSource,
  addons: GltfAddons,
  decode: ImageDecoder = browserImageDecoder,
): AssetLoader<Texture> {
  return {
    type: "texture",
    async load(entry, bytes, ctx) {
      const current = context();
      if (current === null) {
        throw assetsErrors.assetLoadFailed({
          id: ctx.id,
          file: entry.file,
          cause: "the renderer is not started (texture Assets load after renderer init)",
        });
      }
      const t = skinningThree(current.three);
      const meta = entry.meta as Partial<TextureMeta> | undefined;
      const wanted = meta?.colorSpace === "linear" ? t.LinearSRGBColorSpace : t.SRGBColorSpace;
      const mimeType = textureMimeType(entry);
      let texture: LoadedTexture;
      if (mimeType === "image/ktx2") {
        const loader = await addons.ktx2Loader(current.renderer);
        texture = await new Promise<LoadedTexture>((resolve, reject) =>
          loader.parse(bytes, (value) => resolve(value as LoadedTexture), reject)
        );
        if (!sameColorSpace(texture.colorSpace, wanted, t.NoColorSpace, t.LinearSRGBColorSpace)) {
          texture.dispose();
          throw assetsErrors.assetLoadFailed({
            id: ctx.id,
            file: entry.file,
            cause: `the KTX2 data format says color space "${texture.colorSpace}" but the ` +
              `manifest says "${meta?.colorSpace ?? "srgb"}" (re-run deno task assets:import)`,
          });
        }
        // M18 (AST-18, §11): `low` drops the top mip of large KTX2 textures before the upload.
        skipTopMips(texture as unknown as MipSkipTexture, current.textureMipSkip ?? 0);
      } else {
        texture = new t.Texture(await decode(bytes, mimeType));
        texture.generateMipmaps = meta?.mipmaps ?? true;
        texture.minFilter = texture.generateMipmaps ? t.LinearMipmapLinearFilter : t.LinearFilter;
      }
      texture.colorSpace = wanted;
      texture.flipY = false;
      texture.magFilter = t.LinearFilter;
      texture.needsUpdate = true;
      return { value: texture, gpuBytes: textureBytes(texture, meta) };
    },
    dispose(texture) {
      texture.dispose();
    },
  };
}

/** KTX2 linear data may report NoColorSpace; it matches a "linear" manifest entry. */
function sameColorSpace(actual: string, wanted: string, none: string, linear: string): boolean {
  if (actual === wanted) return true;
  return wanted === linear && actual === none;
}

/** Transcoded bytes of a KTX2 texture (its mip levels), else RGBA8 with a third for mipmaps. */
function textureBytes(texture: LoadedTexture, meta: Partial<TextureMeta> | undefined): number {
  const mipmaps = texture.mipmaps;
  if (mipmaps !== undefined && mipmaps.length > 0) {
    let bytes = 0;
    for (const level of mipmaps) bytes += level.data.byteLength;
    return bytes;
  }
  const width = texture.image?.width ?? meta?.width ?? 1;
  const height = texture.image?.height ?? meta?.height ?? 1;
  const base = width * height * 4;
  return texture.generateMipmaps ? Math.ceil(base * 4 / 3) : base;
}
