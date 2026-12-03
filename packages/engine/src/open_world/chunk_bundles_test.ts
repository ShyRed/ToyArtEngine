/**
 * Per-Chunk asset bundles (M13 §9, AST-11): the placed Prefabs of a Chunk (and the Level for the
 * home Chunk), `visible` / `near` / `prefetch` priorities, `fullContent` waiting for its bundle, a
 * re-queue when the Edit Layer changes the Prefab list, and the release on unload.
 */

import { assert, assertEquals } from "@std/assert";
import type { AssetBundle, AssetPriority, BundleHandle, BundleProgress } from "@toyart/assets";
import type { HeadlessGame } from "../../mod.ts";
import { useOpenWorldSources } from "./open_world_sources.ts";
import { openWorldChunk, openWorldTestGame } from "./test_support.ts";

/** `loadBundle` and `releaseBundle` that log calls; bundles finish when the test says so. */
class TestBundles {
  readonly loads: { id: string; assets: string[]; priority: AssetPriority }[] = [];
  readonly releases: string[] = [];
  readonly #finish = new Map<string, () => void>();
  readonly #handles = new Map<string, BundleHandle>();

  load(bundle: AssetBundle, priority: AssetPriority): BundleHandle {
    this.loads.push({ id: bundle.id, assets: [...bundle.assets], priority });
    const held = this.#handles.get(bundle.id);
    if (held !== undefined) return held;
    const progress: BundleProgress = {
      loaded: 0,
      failed: 0,
      total: 1,
      bytesLoaded: 0,
      bytesTotal: 0,
    };
    const done = new Promise<BundleProgress>((resolve) =>
      this.#finish.set(bundle.id, () => resolve(progress))
    );
    const handle = { id: bundle.id, progress, done, onProgress: () => () => {} };
    this.#handles.set(bundle.id, handle);
    return handle;
  }

  release(id: string): void {
    this.releases.push(id);
    this.#handles.delete(id);
  }

  finish(id: string): void {
    this.#finish.get(id)?.();
  }

  loaded(id: string): { assets: string[]; priority: AssetPriority } | undefined {
    const load = this.loads.findLast((entry) => entry.id === id);
    return load === undefined ? undefined : { assets: load.assets, priority: load.priority };
  }
}

async function bundleRig(rings: Record<string, number>) {
  const rig = await openWorldTestGame({ openWorld: { rings } });
  const bundles = new TestBundles();
  useOpenWorldSources(rig.game.world, {
    ...stillSources(rig),
    loadBundle: (_world, bundle, priority) => bundles.load(bundle, priority),
    releaseBundle: (_world, id) => bundles.release(id),
  });
  const focus = rig.game.world.spawn({ transform: { position: { x: 32, y: 0, z: 32 } } });
  rig.game.openWorld.focus = focus.id;
  return { ...rig, bundles, focus };
}

/** The test rig's sources, kept when the bundles are swapped. */
function stillSources(rig: Awaited<ReturnType<typeof openWorldTestGame>>) {
  return {
    link: () => rig.link,
    criticalData: () => rig.store,
    ...rig.stores.view(),
  };
}

function placePrefab(game: HeadlessGame, prefab: string, x: number, z: number): void {
  game.world.spawn({
    transform: { position: { x, y: 0, z } },
    editPlaced: {},
    prefabInstance: { prefab, path: "" },
  });
}

function hasContent(game: HeadlessGame, x: number, z: number): boolean {
  return game.world.entities.some((e) => e.name?.value === `chunk ${x},${z} levelRecipe`);
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

Deno.test("a Chunk's bundle holds its placed Prefabs (and the Level at home); content waits for it", async () => {
  const { game, store, bundles, focus } = await bundleRig({ simulate: 0, render: 1, lowDetail: 1 });
  try {
    placePrefab(game, "prefab.crate", 70, 10);
    placePrefab(game, "prefab.lamp", 100, 60);
    game.step(1);
    store.set(openWorldChunk(0, 0));
    store.set(openWorldChunk(1, 0));
    game.step(1);
    assertEquals(bundles.loaded("chunk:0,0"), { assets: ["level.open-test"], priority: "visible" });
    assertEquals(bundles.loaded("chunk:1,0"), {
      assets: ["prefab.crate", "prefab.lamp"],
      priority: "visible",
    });
    game.step(2);
    assertEquals(hasContent(game, 0, 0), false, "fullContent is skipped while the bundle loads");
    bundles.finish("chunk:0,0");
    await settle();
    game.step(1);
    assertEquals(hasContent(game, 0, 0), true);
    assertEquals(hasContent(game, 1, 0), false, "its own bundle still loads");

    focus.transform.position.x = 32 + 64 * 10;
    for (let i = 0; i < 3; i++) game.step(1);
    assert(bundles.releases.includes("chunk:0,0"), "an unloaded Chunk releases its bundle");
    assert(bundles.releases.includes("chunk:1,0"));
  } finally {
    game.stop();
  }
});

Deno.test("an Edit Layer that changes a Chunk's placed Prefabs re-queues its bundle", async () => {
  const { game, store, stores, bundles } = await bundleRig({
    simulate: 0,
    render: 1,
    lowDetail: 1,
  });
  try {
    game.step(1);
    store.set(openWorldChunk(1, 0));
    game.step(1);
    assertEquals(bundles.loaded("chunk:1,0")?.assets, []);
    placePrefab(game, "prefab.crate", 70, 10);
    stores.setLayer({ x: 1, z: 0 }, 1);
    game.step(1);
    assertEquals(bundles.releases, ["chunk:1,0"]);
    assertEquals(bundles.loaded("chunk:1,0")?.assets, ["prefab.crate"]);
    stores.setLayer({ x: 1, z: 0 }, 2); // a terrain op: same Prefabs, no new bundle
    const loads = bundles.loads.length;
    game.step(1);
    assertEquals(bundles.loads.length, loads);
  } finally {
    game.stop();
  }
});

Deno.test("Chunks one ring beyond render ahead of the motion prefetch; low detail loads near", async () => {
  const { game, store, bundles, focus } = await bundleRig({ simulate: 0, render: 1, lowDetail: 3 });
  try {
    game.step(1);
    focus.transform.position.x += 2; // moving +x
    game.step(1);
    assertEquals(bundles.loaded("chunk:2,0")?.priority, "prefetch");
    assertEquals(bundles.loaded("chunk:2,1")?.priority, "prefetch", "within 60 degrees");
    assertEquals(bundles.loaded("chunk:-2,0"), undefined, "behind the motion");
    assertEquals(bundles.loaded("chunk:3,0"), undefined, "two rings beyond render");
    assertEquals(bundles.loaded("chunk:0,2"), undefined, "beside the motion");

    store.set(openWorldChunk(-3, 0)); // a low-detail Chunk with full data
    game.step(1);
    assertEquals(bundles.loaded("chunk:-3,0")?.priority, "near");

    focus.transform.position.z += 4; // turning to +z: (2, 0) is no longer ahead
    game.step(1);
    assert(bundles.releases.includes("chunk:2,0"), "a prefetch that is no longer ahead goes");
    assertEquals(bundles.loaded("chunk:0,2")?.priority, "prefetch");
  } finally {
    game.stop();
  }
});
