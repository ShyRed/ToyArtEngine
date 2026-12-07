/**
 * KTX2 top-mip skip (AST-18, M18 contract §11, §19.2): the size and level-count rules, the dropped
 * levels and image size, and the `texture` loader on `low` (kept bytes in `gpuBytes`) versus
 * `high`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { AssetManifestEntry } from "@toyart/assets";
import { three } from "../models/model_test_kit.ts";
import { type LoadedTexture, skinningThree } from "../three_types_skinning.ts";
import { type GltfAddonImports, GltfAddons } from "./load_gltf_addons.ts";
import { MIP_SKIP_MIN_SIZE, type MipLevel, mipLevelsToSkip, skipTopMips } from "./mip_skip.ts";
import { createTextureLoader } from "./texture_loader.ts";

const t = skinningThree(three);

/** A mip chain from `size` down to 1 px (RGBA8 bytes per level). */
function chain(size: number): MipLevel[] {
  const levels: MipLevel[] = [];
  for (let side = size; side >= 1; side = Math.floor(side / 2)) {
    levels.push({ data: new Uint8Array(side * side * 4), width: side, height: side });
  }
  return levels;
}

Deno.test("mipLevelsToSkip: at least 512 px and skip + 2 levels, else 0", () => {
  assertEquals(MIP_SKIP_MIN_SIZE, 512);
  assertEquals(mipLevelsToSkip(512, 512, 10, 1), 1);
  assertEquals(mipLevelsToSkip(1024, 256, 3, 1), 1, "the larger side counts");
  assertEquals(mipLevelsToSkip(511, 511, 10, 1), 0, "below 512 px");
  assertEquals(mipLevelsToSkip(1024, 1024, 2, 1), 0, "fewer than skip + 2 levels");
  assertEquals(mipLevelsToSkip(1024, 1024, 4, 2), 2);
  assertEquals(mipLevelsToSkip(1024, 1024, 3, 2), 0);
  assertEquals(mipLevelsToSkip(1024, 1024, 10, 0), 0, "medium and high skip nothing");
});

Deno.test("skipTopMips drops the top levels and sets the image to the new top level", () => {
  const texture = { mipmaps: chain(1024), image: { width: 1024, height: 1024 } };
  assertEquals(skipTopMips(texture, 1), 1);
  assertEquals(texture.mipmaps.length, 10);
  assertEquals(texture.mipmaps[0].width, 512);
  assertEquals(texture.image, { width: 512, height: 512 });
  const small = { mipmaps: chain(256), image: { width: 256, height: 256 } };
  assertEquals(skipTopMips(small, 1), 0);
  assertEquals(small.mipmaps.length, 9);
  const none: { mipmaps?: MipLevel[]; image: null } = { image: null };
  assertEquals(skipTopMips(none, 1), 0);
});

/** A `texture` loader whose stub KTX2Loader returns a 1024 px chain, at `skip`. */
function ktx2Loader(skip: number | undefined) {
  const imports = {
    ktx2Loader: () =>
      Promise.resolve({
        LoadingManager: class {
          setURLModifier() {
            return this;
          }
        },
        KTX2Loader: class {
          detectSupport() {
            return this;
          }
          parse(_buffer: ArrayBuffer, onLoad: (texture: unknown) => void) {
            const levels = chain(1024);
            const texture = new t.Texture({ width: 1024, height: 1024 }) as unknown as {
              mipmaps: MipLevel[];
              colorSpace: string;
            };
            texture.mipmaps = levels;
            texture.colorSpace = t.SRGBColorSpace;
            onLoad(texture);
          }
        },
      }),
  } as unknown as GltfAddonImports;
  return createTextureLoader(
    () => ({ three, renderer: {}, ...(skip === undefined ? {} : { textureMipSkip: skip }) }),
    new GltfAddons(imports),
  );
}

const ENTRY: AssetManifestEntry = {
  type: "texture",
  file: "imported/rug.ktx2",
  hash: "sha256-0",
  size: 4,
  deps: [],
  meta: { colorSpace: "srgb", format: "ktx2-etc1s" } as never,
};
const CONTEXT = {
  id: "texture.rug",
  acquire: () => {
    throw new Error("unused");
  },
  log: console as never,
};

Deno.test("the texture loader skips the top KTX2 mip on low; gpuBytes counts the kept levels", async () => {
  const full = chain(1024).reduce((sum, level) => sum + level.data.byteLength, 0);
  const top = 1024 * 1024 * 4;
  const high = await ktx2Loader(0).load(ENTRY, new ArrayBuffer(4), CONTEXT);
  assertEquals((high.value as LoadedTexture).mipmaps?.length, 11);
  assertEquals(high.gpuBytes, full);
  const absent = await ktx2Loader(undefined).load(ENTRY, new ArrayBuffer(4), CONTEXT);
  assertEquals(absent.gpuBytes, full, "no skip without a Quality");
  const low = await ktx2Loader(1).load(ENTRY, new ArrayBuffer(4), CONTEXT);
  const texture = low.value as LoadedTexture;
  assertEquals(texture.mipmaps?.length, 10);
  assertEquals(texture.image?.width, 512);
  assertEquals(low.gpuBytes, full - top);
});
