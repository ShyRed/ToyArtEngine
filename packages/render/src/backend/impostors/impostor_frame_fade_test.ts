/**
 * `ImpostorRenderer.frame` writes each owner mesh's card share with the fade math written out
 * (M21 I7: no boxed call arguments per owner); these tests hold it equal to `impostorFrameFade`,
 * in play and in the Level warm-up's hidden Frames.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { GenerationCache } from "@toyart/procgen";
import {
  IMPOSTOR_WARM_UP_FADE,
  impostorFrameFade,
  impostorStartM,
} from "../../impostors/impostor_fade.ts";
import { qualitySettings } from "../../quality.ts";
import type { Any } from "../grass/grass_material.ts";
import { generatedBench } from "../generated/generated_test_kit.ts";
import { IMPOSTOR_FADE_USER_DATA, ImpostorFadeValue } from "../materials/impostor_fade_term.ts";
import { three } from "../particles/renderable_test_kit.ts";
import { atlasSize } from "./impostor_atlas.ts";
import { encodeImpostorEntry, ImpostorAtlasStore } from "./impostor_cache.ts";
import { ImpostorRenderer } from "./impostor_renderer.ts";

/** The species' baked offset in the cached entries: the card centre sits 2 m above the root. */
const OFFSET_Y = 2;

/** Trees on a line from 10 m to 79 m: meshes, cards and both inside the fade band. */
async function impostorBench() {
  const settings = qualitySettings("high");
  const viewSize = settings.impostorViewSize;
  const edge = atlasSize(viewSize);
  const bytes = encodeImpostorEntry({
    viewSize,
    offset: { x: 0, y: OFFSET_Y, z: 0 },
    radius: 2,
    pixels: new Uint8Array(edge * edge * 4),
  });
  const cache = { get: () => Promise.resolve(bytes), put: () => Promise.resolve() };
  const store = new ImpostorAtlasStore(Promise.resolve(cache as unknown as GenerationCache));
  const bench = generatedBench("high");
  const world = bench.sim.world;
  const impostors = new ImpostorRenderer(three, null, bench.scene, world, {
    settings,
    backend: "webgl2",
    store,
  });
  impostors.start();
  const distances: number[] = [];
  for (let i = 0; i < 24; i++) {
    const x = 10 + i * 3;
    world.spawn({
      transform: { position: { x, y: 0, z: 0 } },
      recipe: { recipe: "tree.layered-oak", seed: 1 },
    });
    distances.push(x);
  }
  await bench.settle();
  await impostors.loadCached();
  const start = impostorStartM(settings);
  return { bench, impostors, distances, start };
}

/** The distinct card shares written into the scene's mesh `userData`, ascending. */
function writtenShares(scene: Any): number[] {
  const shares = new Set<number>();
  scene.traverse((object: Any) => {
    const holder = object.userData?.[IMPOSTOR_FADE_USER_DATA];
    if (holder instanceof ImpostorFadeValue) shares.add(holder.value);
  });
  return [...shares].sort((a, b) => a - b);
}

Deno.test("ImpostorRenderer.frame writes impostorFrameFade into every owner mesh", async () => {
  const { bench, impostors, distances, start } = await impostorBench();
  try {
    // The camera at the cards' height, so the distance is the horizontal one.
    impostors.frame({ x: 0, y: OFFSET_Y, z: 0 });
    const expected = [...new Set(distances.map((d) => impostorFrameFade(d, start, false)))]
      .sort((a, b) => a - b);
    const written = writtenShares(bench.scene);
    assert(expected.some((fade) => fade > 0 && fade < 1), "some trees inside the fade band");
    assertEquals(written.length, expected.length);
    for (let i = 0; i < expected.length; i++) assertAlmostEquals(written[i], expected[i], 1e-9);
  } finally {
    impostors.dispose();
    bench.content.dispose();
  }
});

Deno.test("ImpostorRenderer.frame writes the warm-up share at any distance", async () => {
  const { bench, impostors } = await impostorBench();
  try {
    impostors.warmUp = true;
    impostors.frame({ x: 0, y: OFFSET_Y, z: 0 });
    assertEquals(writtenShares(bench.scene), [IMPOSTOR_WARM_UP_FADE]);
  } finally {
    impostors.dispose();
    bench.content.dispose();
  }
});
