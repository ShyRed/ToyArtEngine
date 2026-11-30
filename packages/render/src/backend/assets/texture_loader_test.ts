/**
 * The `texture` loader (AST-04, M04 §12.2): the PNG path headless with a stub decoder (color space
 * from the manifest, mipmaps, linear filtering, glTF `flipY` false, GPU bytes), and the KTX2 path
 * with a stub `KTX2Loader` whose data format disagrees with the manifest (TAE7003).
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import type { AssetManifestEntry } from "@toyart/assets";
import { isToyArtError } from "@toyart/core";
import { three } from "../models/model_test_kit.ts";
import { type LoadedTexture, skinningThree } from "../three_types_skinning.ts";
import { type GltfAddonImports, GltfAddons } from "./load_gltf_addons.ts";
import { BASIS_TRANSCODER_WASM_URL } from "./basis_transcoder_files.ts";
import { createTextureLoader, textureMimeType } from "./texture_loader.ts";

const t = skinningThree(three);
const context = {
  id: "texture.felt-dots",
  acquire: () => {
    throw new Error("unused");
  },
  log: console as never,
};

function entry(file: string, meta: Record<string, unknown>): AssetManifestEntry {
  return { type: "texture", file, hash: "sha256-0", size: 4, deps: [], meta: meta as never };
}

Deno.test("PNG: decoded, color space from meta, mipmaps, linear filters, flipY false", async () => {
  const decoded: string[] = [];
  const loader = createTextureLoader(
    () => ({ three, renderer: null }),
    new GltfAddons(),
    (_bytes, mime) => {
      decoded.push(mime);
      return Promise.resolve({ width: 64, height: 32 });
    },
  );
  const result = await loader.load(
    entry("imported/felt.png", {
      width: 64,
      height: 32,
      colorSpace: "srgb",
      mipmaps: true,
      format: "png",
    }),
    new ArrayBuffer(4),
    context,
  );
  const texture = result.value as LoadedTexture;
  assertEquals(decoded, ["image/png"]);
  assertEquals(texture.colorSpace, t.SRGBColorSpace);
  assertEquals(texture.flipY, false);
  assertEquals(texture.generateMipmaps, true);
  assertEquals(texture.minFilter, t.LinearMipmapLinearFilter);
  assertEquals(texture.magFilter, t.LinearFilter);
  assertEquals(result.gpuBytes, Math.ceil(64 * 32 * 4 * 4 / 3));
  const linear = await loader.load(
    entry("imported/data.png", { colorSpace: "linear", mipmaps: false, format: "png" }),
    new ArrayBuffer(4),
    context,
  );
  assertEquals((linear.value as LoadedTexture).colorSpace, t.LinearSRGBColorSpace);
  assertEquals((linear.value as LoadedTexture).minFilter, t.LinearFilter, "never nearest");
});

Deno.test("textureMimeType by meta format, then extension", () => {
  assertEquals(textureMimeType(entry("a.ktx2", {})), "image/ktx2");
  assertEquals(textureMimeType(entry("a.bin", { format: "ktx2-etc1s" })), "image/ktx2");
  assertEquals(textureMimeType(entry("a.jpg", {})), "image/jpeg");
  assertEquals(textureMimeType(entry("a.webp", {})), "image/webp");
});

Deno.test("KTX2 whose data format disagrees with the manifest color space fails with TAE7003", async () => {
  const detected: unknown[] = [];
  const managers: unknown[] = [];
  class LoadingManager {
    modifier: ((url: string) => string) | null = null;
    setURLModifier(modifier: (url: string) => string) {
      this.modifier = modifier;
      return this;
    }
  }
  const imports = {
    ktx2Loader: () =>
      Promise.resolve({
        LoadingManager,
        KTX2Loader: class {
          constructor(manager: unknown) {
            managers.push(manager);
          }
          detectSupport(renderer: unknown) {
            detected.push(renderer);
            return this;
          }
          parse(_buffer: ArrayBuffer, onLoad: (texture: unknown) => void) {
            const texture = new t.Texture();
            texture.colorSpace = t.LinearSRGBColorSpace;
            onLoad(texture);
          }
        },
      }),
  } as unknown as GltfAddonImports;
  const renderer = { name: "renderer" };
  const loader = createTextureLoader(() => ({ three, renderer }), new GltfAddons(imports));
  const error = await assertRejects(() =>
    loader.load(
      entry("imported/rug.ktx2", { colorSpace: "srgb", format: "ktx2-etc1s" }),
      new ArrayBuffer(4),
      context,
    )
  );
  assert(isToyArtError(error, "TAE7003"));
  assertEquals(detected, [renderer], "detectSupport(renderer) once");
  // The transcoder requests go to the engine's build without runtime code generation.
  const manager = managers[0] as LoadingManager;
  assertEquals(
    manager.modifier?.("https://x/three/libs/basis/basis_transcoder.wasm"),
    BASIS_TRANSCODER_WASM_URL,
  );
  assertEquals(manager.modifier?.("https://x/rug.ktx2"), "https://x/rug.ktx2");
});
