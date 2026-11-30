/**
 * Ref counting and disposal (AST-10, M04 §10.4–§10.5): handles are counted references, an Asset
 * whose count reaches 0 is disposed at the end of the Frame unless re-acquired first, and a Level
 * load that acquires the new group before releasing the old one keeps shared Assets loaded.
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createAssetRegistry } from "./asset_registry.ts";
import { assetRegistrySeams } from "./registry_seams.ts";
import { entryFor, manifestOf, memorySource, recordingLoader } from "./test_support.ts";

/** A registry with a recording mesh loader over three meshes a, b, c. */
async function meshRegistry() {
  const files = { "imported/a.glb": "a", "imported/b.glb": "b", "imported/c.glb": "c" };
  const source = memorySource(files);
  const registry = createAssetRegistry({
    source,
    manifest: manifestOf({
      "mesh.a": await entryFor("mesh", "imported/a.glb", "a"),
      "mesh.b": await entryFor("mesh", "imported/b.glb", "b"),
      "mesh.c": await entryFor("mesh", "imported/c.glb", "c"),
    }),
  });
  const loader = recordingLoader("mesh", 10);
  registry.registerLoader(loader);
  return { registry, loader, source, seams: assetRegistrySeams(registry) };
}

/** Ref count of `id` as automation reports it. */
function refsOf(seams: ReturnType<typeof assetRegistrySeams>, id: string): number {
  return seams.assets().find((info) => info.id === id)?.refs ?? -1;
}

Deno.test("release twice throws TAE7009; a released handle reports status released", async () => {
  const { registry } = await meshRegistry();
  const handle = registry.acquire("mesh.a");
  await handle.ready;
  handle.release();
  assertEquals([handle.status, handle.value], ["released", undefined]);
  assert(isToyArtError(assertThrows(() => handle.release()), "TAE7009"));
});

Deno.test("count 0 disposes at the end of the Frame, not at release; loads once while shared", async () => {
  const { registry, loader, seams } = await meshRegistry();
  const first = registry.acquire("mesh.a");
  const second = registry.acquire("mesh.a");
  await first.ready;
  assertEquals([loader.loaded, refsOf(seams, "mesh.a")], [["mesh.a"], 2]);
  first.release();
  assertEquals(seams.endFrame(), 0); // still referenced
  second.release();
  assertEquals(loader.disposed, []); // not before the end of the Frame
  assertEquals(registry.stats().bytes.mesh, 10);
  assertEquals(seams.endFrame(), 1);
  assertEquals(loader.disposed, [1]);
  assertEquals(registry.stats().bytes.mesh, 0);
  assertEquals(registry.stats().counts.released, 1);
  const again = registry.acquire("mesh.a"); // a fresh load
  await again.ready;
  assertEquals(loader.loaded, ["mesh.a", "mesh.a"]);
  again.release();
});

Deno.test("re-acquiring in the same Frame cancels the disposal", async () => {
  const { registry, loader, seams } = await meshRegistry();
  const handle = registry.acquire("mesh.a");
  await handle.ready;
  handle.release();
  const again = registry.acquire("mesh.a");
  assertEquals(again.status, "ready");
  assertEquals(seams.endFrame(), 0);
  assertEquals([loader.loaded.length, loader.disposed], [1, []]);
  again.release();
});

Deno.test("a Level switch acquires the new group before releasing the old: shared Assets survive", async () => {
  const { registry, loader, seams } = await meshRegistry();
  const oldLevel = await registry.preload(["mesh.a", "mesh.b"]);
  const newLevel = await registry.preload(["mesh.b", "mesh.c"]);
  oldLevel.release();
  seams.endFrame();
  // b loaded once; a and b load concurrently, so their order is not fixed.
  assertEquals([...loader.loaded].sort(), ["mesh.a", "mesh.b", "mesh.c"]);
  assertEquals(loader.disposed, [loader.loaded.indexOf("mesh.a") + 1]); // only a (serials count loads)
  assertEquals([refsOf(seams, "mesh.a"), refsOf(seams, "mesh.b"), refsOf(seams, "mesh.c")], [
    0,
    1,
    1,
  ]);
  newLevel.release();
  assert(isToyArtError(assertThrows(() => newLevel.release()), "TAE7009"));
  seams.endFrame();
  assertEquals(registry.stats().counts, { loading: 0, ready: 0, failed: 0, released: 3 });
});

Deno.test("a load released before it finishes disposes its result when it arrives", async () => {
  const { registry, loader, source, seams } = await meshRegistry();
  source.delayMs = 5;
  const handle = registry.acquire("mesh.a");
  const pending = handle.ready;
  await new Promise((resolve) => setTimeout(resolve, 0)); // the fetch is under way
  handle.release();
  assertEquals(seams.endFrame(), 1);
  await assertRejects(() => pending);
  assertEquals([loader.loaded, loader.disposed], [["mesh.a"], [1]]);
  assertEquals(registry.stats().bytes.mesh, 0);
  // Released before the fetch started: nothing is fetched or loaded at all.
  const early = registry.acquire("mesh.b");
  const earlyReady = early.ready;
  early.release();
  seams.endFrame();
  await assertRejects(() => earlyReady);
  assertEquals(source.fetched, ["imported/a.glb"]);
});

Deno.test("a loader's ctx.acquire holds dependencies only for the duration of the load", async () => {
  const { registry, seams } = await meshRegistry();
  registry.registerLoader({
    type: "texture",
    async load(_entry, _bytes, ctx) {
      const dependency = ctx.acquire("mesh.b");
      await dependency.ready;
      return { value: "texture", gpuBytes: 1 };
    },
    dispose() {},
  });
  registry.registerEntry("texture.t", await entryFor("texture", "imported/a.glb", "a"));
  const texture = registry.acquire("texture.t");
  await texture.ready;
  assertEquals(refsOf(seams, "mesh.b"), 0);
  assertEquals(seams.endFrame(), 1); // the dependency's lease ended with the load
  texture.release();
});
