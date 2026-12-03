/**
 * The Asset load queue (M13 §9, AST-11): priorities with FIFO, concurrency, shared Assets and
 * dependencies loading once, progress by manifest bytes, setPriority, cancel and release. The
 * registry is a small fake whose loads the test settles by hand.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { AssetId } from "../asset_id.ts";
import type { AssetHandle } from "../registry/asset_handle.ts";
import type { AssetManifestEntry } from "../manifest/manifest_format.ts";
import {
  AssetLoadQueue,
  type AssetLoadQueueRegistry,
  type BundleProgress,
} from "./asset_load_queue.ts";

interface FakeLoad {
  readonly id: AssetId;
  resolve(): void;
  reject(): void;
  released: number;
}

/** A registry whose acquires stay loading until the test settles them. */
function fakeRegistry(sizes: Record<string, number>, deps: Record<string, string[]> = {}) {
  const loads: FakeLoad[] = [];
  const registry: AssetLoadQueueRegistry = {
    entry: (id) =>
      id in sizes
        ? { size: sizes[id], deps: deps[id] ?? [] } as unknown as AssetManifestEntry
        : undefined,
    dependencies: (id) => {
      const result = new Set<string>();
      const visit = (next: string) => {
        for (const dep of deps[next] ?? []) {
          if (!result.has(dep)) {
            result.add(dep);
            visit(dep);
          }
        }
      };
      visit(id);
      return [...result].sort() as AssetId[];
    },
    acquire<T>(id: AssetId): AssetHandle<T> {
      let resolve!: () => void;
      let reject!: () => void;
      const ready = new Promise<T>((ok, fail) => {
        resolve = () => ok(undefined as T);
        reject = () => fail(new Error(`failed ${id}`));
      });
      ready.catch(() => {});
      const load: FakeLoad = { id, resolve, reject, released: 0 };
      loads.push(load);
      return {
        id,
        type: "data",
        status: "loading",
        value: undefined,
        error: undefined,
        version: 0,
        ready,
        release: () => void load.released++,
      } as AssetHandle<T>;
    },
  };
  return { registry, loads };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const ids = (loads: readonly FakeLoad[]) => loads.map((load) => load.id);

Deno.test("visible before near before prefetch, FIFO within a priority, 4 at a time", async () => {
  const sizes: Record<string, number> = {};
  for (const name of ["p1", "n1", "n2", "v1", "v2", "v3", "v4", "v5"]) sizes[`data.${name}`] = 10;
  const { registry, loads } = fakeRegistry(sizes);
  // Concurrency 1 makes the order fully visible.
  const serial = new AssetLoadQueue(registry, { concurrency: 1 });
  serial.load({ id: "p", assets: ["data.p1" as AssetId] }, "prefetch"); // starts at once
  serial.load({ id: "n", assets: ["data.n1", "data.n2"] as AssetId[] }, "near");
  serial.load({ id: "v", assets: ["data.v1", "data.v2"] as AssetId[] }, "visible");
  serial.load({ id: "v2", assets: ["data.v3"] as AssetId[] }, "visible");
  assertEquals(serial.pending, 6);
  for (let i = 0; i < 6; i++) {
    loads[loads.length - 1].resolve();
    await tick();
  }
  assertEquals(ids(loads), [
    "data.p1",
    "data.v1",
    "data.v2",
    "data.v3",
    "data.n1",
    "data.n2",
  ] as AssetId[]);
  assertEquals(serial.pending, 0);

  loads.length = 0;
  const wide = new AssetLoadQueue(registry);
  wide.load({
    id: "w",
    assets: ["data.v1", "data.v2", "data.v3", "data.v4", "data.v5"] as AssetId[],
  }, "visible");
  assertEquals(loads.length, 4, "4 concurrent loads");
  loads[0].resolve();
  await tick();
  assertEquals(loads.length, 5);
});

Deno.test("shared Assets and dependencies load once; progress counts bytes", async () => {
  const { registry, loads } = fakeRegistry(
    { "prefab.house": 100, "mesh.house": 1000, "texture.wood": 500, "prefab.tree": 50 },
    { "prefab.house": ["mesh.house"], "mesh.house": ["texture.wood"] },
  );
  const queue = new AssetLoadQueue(registry);
  const a = queue.load({ id: "chunk:0,0", assets: ["prefab.house"] as AssetId[] }, "visible");
  const b = queue.load(
    { id: "chunk:1,0", assets: ["prefab.house", "prefab.tree", "prefab.tree"] as AssetId[] },
    "near",
  );
  assertEquals(
    ids(loads),
    ["mesh.house", "texture.wood", "prefab.house", "prefab.tree"] as AssetId[],
  );
  assertEquals(a.progress, { loaded: 0, failed: 0, total: 3, bytesLoaded: 0, bytesTotal: 1600 });
  assertEquals(b.progress.total, 4);
  const seen: BundleProgress[] = [];
  a.onProgress((progress) => seen.push(progress));
  for (const load of loads.slice(0, 3)) load.resolve();
  loads[3].reject();
  assertEquals(await a.done, {
    loaded: 3,
    failed: 0,
    total: 3,
    bytesLoaded: 1600,
    bytesTotal: 1600,
  });
  assertEquals(await b.done, {
    loaded: 3,
    failed: 1,
    total: 4,
    bytesLoaded: 1600,
    bytesTotal: 1650,
  });
  assertEquals(seen.length, 3);
  // Loading the same bundle again returns its handle; a new bundle reuses loaded Assets.
  assertEquals(queue.load({ id: "chunk:0,0", assets: [] }, "visible"), a);
  const c = queue.load({ id: "chunk:2,0", assets: ["mesh.house"] as AssetId[] }, "prefetch");
  assertEquals(c.progress.loaded, 2);
  assertEquals(loads.length, 4, "nothing loads twice");
  queue.release("chunk:0,0");
  queue.release("chunk:1,0");
  assertEquals(loads.find((load) => load.id === "prefab.house")!.released, 1);
  assertEquals(loads.find((load) => load.id === "mesh.house")!.released, 0, "chunk:2,0 holds it");
});

Deno.test("setPriority reorders queued bundles; cancel drops queued loads only", async () => {
  const sizes: Record<string, number> = {};
  for (const name of ["a", "b", "c", "d"]) sizes[`data.${name}`] = 1;
  const { registry, loads } = fakeRegistry(sizes);
  const queue = new AssetLoadQueue(registry, { concurrency: 1 });
  queue.load({ id: "first", assets: ["data.a"] as AssetId[] }, "visible");
  const near = queue.load({ id: "near", assets: ["data.b"] as AssetId[] }, "near");
  const later = queue.load({ id: "later", assets: ["data.c", "data.d"] as AssetId[] }, "prefetch");
  queue.setPriority("later", "visible");
  loads[0].resolve();
  await tick();
  assertEquals(loads[1].id, "data.c" as AssetId);
  queue.cancel("later"); // data.c already started; data.d is dropped
  assertEquals(later.progress.total, 1);
  loads[1].resolve();
  assertEquals((await later.done).loaded, 1);
  await tick();
  assertEquals(loads[2].id, "data.b" as AssetId);
  queue.cancel("near");
  assert(loads.length === 3);
  loads[2].resolve();
  assertEquals((await near.done).total, 1);
  assertEquals(queue.pending, 0);
});
