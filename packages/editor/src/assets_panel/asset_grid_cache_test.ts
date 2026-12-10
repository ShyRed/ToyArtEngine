/**
 * The asset grid's thumbnail cache (EDT-31, M22 §10): a thumbnail rendered once is read back from
 * the persistent cache after a reload instead of rendering again (a counting fake renderer and an
 * in-memory fake cache); keys carry the content hash and the thumbnail version; the grid's
 * filters cover type chips and tags (aliases and folder).
 *
 * @module
 */

import { assertEquals, assertRejects } from "@std/assert";
import type { EditorThumbnailCache } from "../host.ts";
import type { ContentThumbnailTarget } from "../save/seams.ts";
import { allAssetTags, type AssetListItem, filterAssetGrid } from "./asset_list.ts";
import {
  assetThumbnailKey,
  createThumbnailLoader,
  recipeGeneratorTag,
  recipeThumbnailKey,
  THUMBNAIL_VERSION,
  type ThumbnailCodec,
  thumbnailDependencies,
  thumbnailTarget,
} from "./thumbnail_cache.ts";

/** A renderer that counts its renders. */
function countingRenderer() {
  const rendered: ContentThumbnailTarget[] = [];
  return {
    rendered,
    thumbnail: (target: ContentThumbnailTarget) => {
      rendered.push(target);
      return Promise.resolve(`data:image/png;base64,${btoa(JSON.stringify(target))}`);
    },
  };
}

/** The persistent cache, kept in memory across "reloads". */
function fakeCache(): EditorThumbnailCache & { readonly entries: Map<string, Blob> } {
  const entries = new Map<string, Blob>();
  return {
    entries,
    get: (key) => Promise.resolve(entries.get(key)),
    put: (key, png) => {
      entries.set(key, png);
      return Promise.resolve();
    },
  };
}

/** A codec without fetch or object URLs: the blob holds the URL text. */
const TEXT_CODEC: ThumbnailCodec = {
  toBlob: (url) => Promise.resolve(new Blob([url], { type: "image/png" })),
  toUrl: (png) => `cached:${png.size}`,
};

/** Lets the loader's background cache write finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const CAR: AssetListItem = {
  id: "mesh.toy-car",
  type: "mesh",
  aliases: ["vehicle"],
  fileName: "toy-car.glb",
  folder: "source/vehicles",
  hash: "sha256-a",
  uploaded: false,
};

Deno.test("a thumbnail rendered once is not rendered again after a reload", async () => {
  const cache = fakeCache();
  const renderer = countingRenderer();
  const key = assetThumbnailKey(CAR);
  const first = createThumbnailLoader({ renderer, cache, codec: TEXT_CODEC });
  const url = await first.load({ mesh: CAR.id }, key);
  assertEquals(await first.load({ mesh: CAR.id }, key), url); // the session map
  await settle();
  assertEquals(renderer.rendered.length, 1);
  assertEquals([...cache.entries.keys()], [key]);

  // A reload: a fresh session map, the same persistent cache.
  const reloaded = createThumbnailLoader({ renderer, cache, codec: TEXT_CODEC });
  assertEquals((await reloaded.load({ mesh: CAR.id }, key)).startsWith("cached:"), true);
  assertEquals(renderer.rendered.length, 1);
});

Deno.test("without a persistent cache, a reload renders again; failures are retried", async () => {
  const renderer = countingRenderer();
  const key = assetThumbnailKey(CAR);
  await createThumbnailLoader({ renderer, codec: TEXT_CODEC }).load({ mesh: CAR.id }, key);
  await createThumbnailLoader({ renderer, codec: TEXT_CODEC }).load({ mesh: CAR.id }, key);
  assertEquals(renderer.rendered.length, 2);

  let fail = true;
  const flaky = {
    thumbnail: () => fail ? Promise.reject(new Error("lost")) : Promise.resolve("data:ok"),
  };
  const loader = createThumbnailLoader({ renderer: flaky, codec: TEXT_CODEC });
  await assertRejects(() => loader.load({ mesh: CAR.id }, key));
  fail = false;
  assertEquals(await loader.load({ mesh: CAR.id }, key), "data:ok");
  await assertRejects(() => createThumbnailLoader({ renderer: {} }).load({ mesh: "x" }, "k"));
});

Deno.test("keys carry the content hash or the Recipe version and seed, plus the version", () => {
  assertEquals(assetThumbnailKey(CAR), `sha256-a:${THUMBNAIL_VERSION}`);
  assertEquals(recipeThumbnailKey("oakTree", 2, 7), `oakTree@2:7:${THUMBNAIL_VERSION}`);
  assertEquals(thumbnailTarget(CAR), { mesh: "mesh.toy-car" });
  assertEquals(thumbnailTarget({ id: "prefab.crate", type: "prefab" }), { prefab: "prefab.crate" });
  assertEquals(thumbnailTarget({ id: "recipe.oak", type: "recipe" }), {
    recipe: "recipe.oak",
    seed: 0,
  });
  assertEquals(thumbnailTarget({ id: "audio.pop", type: "audio" }), null);
  const named = (id: string) => id === "recipe.oak" ? "tree.oak" : null;
  assertEquals(thumbnailTarget({ id: "recipe.oak", type: "recipe" }, named), {
    recipe: "tree.oak",
    seed: 0,
  });
  assertEquals(thumbnailTarget({ id: "recipe.gone", type: "recipe" }, named), null);
});

/** A manifest where `prefab.crate` uses a mesh, which uses a texture (hashes by id). */
function crateManifest(hashes: Record<string, string>) {
  const deps: Record<string, string[]> = {
    "prefab.crate": ["mesh.crate"],
    "mesh.crate": ["texture.wood"],
    "texture.wood": [],
  };
  return {
    dependencies: (id: string, options: { readonly transitive?: boolean } = {}) => {
      const direct = deps[id] ?? [];
      if (!options.transitive) return direct;
      const all = new Set<string>();
      const visit = (from: string) => {
        for (const next of deps[from] ?? []) {
          if (all.has(next)) continue;
          all.add(next);
          visit(next);
        }
      };
      visit(id);
      return [...all].sort();
    },
    entry: (id: string) => ({ hash: hashes[id] }) as never,
  };
}

Deno.test("a re-imported dependency of a Prefab renders its thumbnail again", async () => {
  const crate: AssetListItem = { ...CAR, id: "prefab.crate", type: "prefab", hash: "sha256-p" };
  const keyWith = (texture: string) =>
    assetThumbnailKey(
      crate,
      thumbnailDependencies(
        crate,
        crateManifest({ "mesh.crate": "sha256-m", "texture.wood": texture }),
      ),
    );
  const cache = fakeCache();
  const renderer = countingRenderer();
  const target = { prefab: crate.id };
  await createThumbnailLoader({ renderer, cache, codec: TEXT_CODEC }).load(target, keyWith("t1"));
  await settle();
  // A reload with the same dependencies reads the stored picture.
  await createThumbnailLoader({ renderer, cache, codec: TEXT_CODEC }).load(target, keyWith("t1"));
  assertEquals(renderer.rendered.length, 1);
  // The texture two levels down was re-imported: the Prefab's own hash is the same, its key not.
  assertEquals(keyWith("t1") === keyWith("t2"), false);
  assertEquals(keyWith("t1").startsWith("sha256-p+"), true);
  await createThumbnailLoader({ renderer, cache, codec: TEXT_CODEC }).load(target, keyWith("t2"));
  assertEquals(renderer.rendered.length, 2);
});

Deno.test("a Recipe Asset's key carries its Generator Version", () => {
  const oak: AssetListItem = { ...CAR, id: "recipe.oak", type: "recipe", hash: "sha256-r" };
  const manifest = crateManifest({});
  const key = (version: number) =>
    assetThumbnailKey(oak, thumbnailDependencies(oak, manifest, () => `tree@${version}`));
  assertEquals(key(1), `sha256-r+tree@1:${THUMBNAIL_VERSION}`);
  assertEquals(key(1) === key(2), false);
  // A mesh depends on nothing beyond its own content.
  assertEquals(thumbnailDependencies(CAR, manifest), {});
  const library = {
    get: (name: string) => {
      if (name === "tree.oak") return { generator: "tree", generatorVersion: null } as never;
      if (name === "pinned") return { generator: "tree", generatorVersion: 1 } as never;
      throw new Error("unknown");
    },
  };
  const generators = { get: () => ({ version: 3 }) as never };
  assertEquals(recipeGeneratorTag(library, generators, "tree.oak"), "tree@3");
  assertEquals(recipeGeneratorTag(library, generators, "pinned"), "tree@1");
  assertEquals(recipeGeneratorTag(library, generators, "gone"), null);
});

Deno.test("the grid filters by type chips and by tag (aliases and folder)", () => {
  const star: AssetListItem = {
    ...CAR,
    id: "texture.star",
    type: "texture",
    aliases: [],
    fileName: "star.png",
    folder: "source/ui",
    hash: "sha256-b",
  };
  const items = [CAR, star];
  const ids = (types: string[], tag: string | null, query = "") =>
    filterAssetGrid(items, { query, types: new Set(types) as never, tag }).map((item) => item.id);
  assertEquals(ids([], null), ["mesh.toy-car", "texture.star"]);
  assertEquals(ids(["texture"], null), ["texture.star"]);
  assertEquals(ids(["texture", "mesh"], null), ["mesh.toy-car", "texture.star"]);
  assertEquals(ids([], "vehicle"), ["mesh.toy-car"]);
  assertEquals(ids([], "source/ui"), ["texture.star"]);
  assertEquals(ids([], null, "car"), ["mesh.toy-car"]);
  assertEquals(allAssetTags(items), ["source/ui", "source/vehicles", "vehicle"]);
});
