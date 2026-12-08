/**
 * Face atlas textures (M21 contract §15.4): one `DataTexture` per painted atlas, shared by every
 * figure whose atlas has the same cache key (same eyes, mouth and cell size) and counted, so the
 * texture is freed with its last figure. The pixels come painted from the engine glue, which keeps
 * them in the Generation Cache under `bake`.
 *
 * @module
 */

import type { ToyFigureFaceAtlas } from "../../figures/toy_figure_models.ts";
import type { ThreeModule } from "../three_types.ts";
import { type FigureDataTexture, figureThree } from "./figure_three.ts";

interface AtlasEntry {
  readonly texture: FigureDataTexture;
  count: number;
}

/** Counted face atlas textures by cache key. */
export class FaceAtlases {
  readonly #three: ThreeModule;
  readonly #entries = new Map<string, AtlasEntry>();

  constructor(three: ThreeModule) {
    this.#three = three;
  }

  /** The texture of `atlas` (created on first use); pair every call with {@link release}. */
  acquire(atlas: ToyFigureFaceAtlas): FigureDataTexture {
    let entry = this.#entries.get(atlas.key);
    if (entry === undefined) {
      entry = { texture: createAtlasTexture(this.#three, atlas), count: 0 };
      this.#entries.set(atlas.key, entry);
    }
    entry.count++;
    return entry.texture;
  }

  /** Drops one use of the atlas `key`; the last one frees the texture. */
  release(key: string): void {
    const entry = this.#entries.get(key);
    if (entry === undefined) return;
    entry.count--;
    if (entry.count > 0) return;
    entry.texture.dispose();
    this.#entries.delete(key);
  }

  /** Atlas textures alive. */
  get size(): number {
    return this.#entries.size;
  }

  /** Frees every texture. */
  dispose(): void {
    for (const entry of this.#entries.values()) entry.texture.dispose();
    this.#entries.clear();
  }
}

/** A linear, unmipped RGBA8 mask texture (row 0 at v = 0, as painted). */
function createAtlasTexture(three: ThreeModule, atlas: ToyFigureFaceAtlas): FigureDataTexture {
  const t = figureThree(three);
  const texture = new t.DataTexture(atlas.pixels, atlas.width, atlas.height);
  texture.colorSpace = t.NoColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = t.LinearFilter;
  texture.magFilter = t.LinearFilter;
  texture.wrapS = t.ClampToEdgeWrapping;
  texture.wrapT = t.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}
