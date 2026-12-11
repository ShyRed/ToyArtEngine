import { assert, assertEquals, assertNotStrictEquals, assertStrictEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { GenerationCache, TextureBakeSpec } from "@toyart/procgen";
import type { Texture, ThreeModule } from "../three_types.ts";
import { FrameBakeBudget } from "./frame_bake_budget.ts";
import { BakeRunner, type BakeRunnerOptions } from "./bake_runner.ts";
import { bakeGpuBytes, neutralBakeTexture } from "./bake_textures.ts";
import type { BakePixelSource } from "./gpu_bake_source.ts";

class FakeTexture {
  disposed = false;
  name = "";
  needsUpdate = false;
  constructor(readonly image: Uint8Array, readonly width: number) {}
  dispose() {
    this.disposed = true;
  }
}

function fakeThree(): ThreeModule {
  return {
    DataTexture: FakeTexture,
    RGBAFormat: 1023,
    UnsignedByteType: 1009,
    LinearFilter: 1006,
    LinearMipmapLinearFilter: 1008,
    RepeatWrapping: 1000,
    NoColorSpace: "",
  } as unknown as ThreeModule;
}

function memoryCache(): GenerationCache & { readonly map: Map<string, Uint8Array> } {
  const map = new Map<string, Uint8Array>();
  const stats = { hits: 0, misses: 0, bytes: 0, failures: 0 };
  return {
    map,
    stats,
    get: (namespace, key) => Promise.resolve(map.get(`${namespace}/${key}`) ?? null),
    put(namespace, key, bytes) {
      map.set(`${namespace}/${key}`, bytes);
      return Promise.resolve();
    },
  };
}

function fakeSource(fail = false): BakePixelSource & { renders: number; warms: number } {
  return {
    renders: 0,
    warms: 0,
    render(_spec, values, sizePx) {
      this.renders++;
      if (fail) return Promise.reject(new Error("device lost"));
      return Promise.resolve(new Uint8Array(sizePx * sizePx * 4).fill(values.features % 256));
    },
    warm() {
      this.warms++;
    },
    dispose() {},
  };
}

function runner(overrides: Partial<BakeRunnerOptions> = {}) {
  const three = fakeThree();
  const cache = memoryCache();
  const source = fakeSource();
  let clock = 0;
  const options: BakeRunnerOptions = {
    three,
    source,
    cache: Promise.resolve(cache),
    backend: "webgpu",
    quality: () => ({ sizePx: 128, budgetBytes: 64 * 1024 * 1024 }),
    levelName: () => "yard",
    now: () => clock += 5,
    ...overrides,
  };
  return { three, cache, source, runner: new BakeRunner(options) };
}

const GRAIN: TextureBakeSpec = { recipe: "grain", seed: 3 };
const LUMPS: TextureBakeSpec = { recipe: "lumps", seed: 3 };

Deno.test("a bake starts neutral and hands its listeners the baked texture", async () => {
  const { three, runner: bakes, source } = runner();
  const seen: Texture[] = [];
  const lease = bakes.acquire(GRAIN, (texture) => seen.push(texture));
  assertStrictEquals(lease.texture, neutralBakeTexture(three));
  await bakes.whenIdle();
  assertEquals(seen.length, 1);
  assertEquals((seen[0] as unknown as FakeTexture).width, 128);
  assertEquals(source.renders, 1);
  assertEquals(source.warms, 1);
  assertEquals(bakes.stats.resident, 1);
  assertEquals(bakes.stats.gpuBytes, bakeGpuBytes(128));
  assertEquals(bakes.stats.rendered, 1);
  assertEquals(bakes.stats.cacheMisses, 1);
  assert(bakes.stats.totalMs > 0);
});

Deno.test("identical specs share one texture; it is freed when the last use releases", async () => {
  const { runner: bakes, source } = runner();
  const a = bakes.acquire(GRAIN, () => {});
  const b = bakes.acquire({ ...GRAIN, params: {} }, () => {});
  await bakes.whenIdle();
  assertEquals(source.renders, 1);
  assertEquals(bakes.stats.resident, 1);
  a.release();
  assertEquals(bakes.stats.resident, 1);
  b.release();
  b.release(); // twice is harmless
  assertEquals(bakes.stats.resident, 0);
  assertEquals(bakes.stats.gpuBytes, 0);
});

Deno.test("a second runner reads the pixels from the cache instead of rendering", async () => {
  const first = runner();
  first.runner.acquire(GRAIN, () => {});
  await first.runner.whenIdle();
  const second = runner({ cache: Promise.resolve(first.cache) });
  const seen: Texture[] = [];
  second.runner.acquire(GRAIN, (texture) => seen.push(texture));
  await second.runner.whenIdle();
  assertEquals(second.source.renders, 0);
  assertEquals(second.runner.stats.cacheHits, 1);
  assertEquals(second.runner.stats.rendered, 0);
  const cached = [...first.cache.map.values()][0];
  assertEquals((seen[0] as unknown as FakeTexture).image, cached, "the same pixels, cold or warm");
});

Deno.test("over the budget the largest bakes are halved and TAE2024 names the Level once", async () => {
  const logs = captureLogs();
  try {
    const budget = bakeGpuBytes(128) + bakeGpuBytes(64);
    const { runner: bakes } = runner({
      quality: () => ({ sizePx: 128, budgetBytes: budget }),
    });
    const sizes: number[] = [];
    bakes.acquire(GRAIN, (t) => sizes.push((t as unknown as FakeTexture).width));
    bakes.acquire(LUMPS, (t) => sizes.push((t as unknown as FakeTexture).width));
    await bakes.whenIdle();
    assertEquals(sizes.toSorted((a, b) => a - b), [64, 128]);
    assert(bakes.stats.gpuBytes <= budget);
    const warnings = logs.records.filter((record) => record.code === "TAE2024");
    assertEquals(warnings.length, 1);
    assert(warnings[0].message.includes('"yard"'));
  } finally {
    logs.dispose();
  }
});

Deno.test("a cache that rejects every lookup and store never fails a bake (I4)", async () => {
  const logs = captureLogs();
  try {
    const broken: GenerationCache = {
      stats: { hits: 0, misses: 0, bytes: 0, failures: 0 },
      get: () => Promise.reject(new Error("chunk failed to load")),
      put: () => Promise.reject(new Error("chunk failed to load")),
    };
    const { runner: bakes, source } = runner({ cache: Promise.resolve(broken) });
    const seen: Texture[] = [];
    bakes.acquire(GRAIN, (texture) => seen.push(texture));
    await bakes.whenIdle();
    assertEquals(source.renders, 1, "the miss is baked on the GPU");
    assertEquals(seen.length, 1, "the rendered pixels are shown");
    assertEquals(bakes.stats.resident, 1);
    assertEquals(logs.records.filter((record) => record.code === "TAE2022").length, 0);
  } finally {
    logs.dispose();
  }
});

Deno.test("a failed bake keeps the neutral texture and logs TAE2022", async () => {
  const logs = captureLogs();
  try {
    const { three, runner: bakes } = runner({ source: fakeSource(true) });
    const seen: Texture[] = [];
    const lease = bakes.acquire(GRAIN, (texture) => seen.push(texture));
    await bakes.whenIdle();
    assertEquals(seen, []);
    assertStrictEquals(lease.texture, neutralBakeTexture(three));
    assertEquals(logs.records.filter((record) => record.code === "TAE2022").length, 1);
    assertEquals(bakes.stats.resident, 0);
  } finally {
    logs.dispose();
  }
});

Deno.test("without a GPU source a miss stays neutral silently", async () => {
  const logs = captureLogs();
  try {
    const { runner: bakes } = runner({ source: null });
    const seen: Texture[] = [];
    bakes.acquire(GRAIN, (texture) => seen.push(texture));
    await bakes.whenIdle();
    assertEquals(seen, []);
    assertEquals(logs.records.filter((record) => record.level === "warn").length, 0);
  } finally {
    logs.dispose();
  }
});

Deno.test("a Quality switch re-bakes at the new size and frees the old texture", async () => {
  let sizePx = 128;
  const { runner: bakes } = runner({
    quality: () => ({ sizePx, budgetBytes: 64 * 1024 * 1024 }),
  });
  const seen: FakeTexture[] = [];
  bakes.acquire(GRAIN, (texture) => seen.push(texture as unknown as FakeTexture));
  await bakes.whenIdle();
  sizePx = 256;
  bakes.applyQuality();
  await bakes.whenIdle();
  assertEquals(seen.map((texture) => texture.width), [128, 256]);
  assert(seen[0].disposed);
  assert(!seen[1].disposed);
  assertNotStrictEquals(seen[0], seen[1]);
  assertEquals(bakes.stats.resident, 1);
  assertEquals(bakes.stats.gpuBytes, bakeGpuBytes(256));
  bakes.dispose();
  assert(seen[1].disposed);
});

/** Lets pending promise callbacks run (a deferred bake's readback and upload). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

Deno.test("cache misses wait for the warm-up, then render one per drawn Frame", async () => {
  const { runner: bakes, source } = runner();
  const seen: Texture[] = [];
  bakes.acquire(GRAIN, (texture) => seen.push(texture));
  bakes.acquire(LUMPS, (texture) => seen.push(texture));
  await bakes.whenCached();
  assertEquals([source.renders, source.warms, bakes.stats.cacheMisses], [0, 1, 2]);
  assertEquals(seen.length, 0, "the materials keep the neutral bake");
  bakes.frame();
  assertEquals(source.renders, 0, "held until the Level warm-up is done");
  bakes.startDeferred();
  bakes.frame();
  assertEquals(source.renders, 1);
  await settle();
  assertEquals(seen.length, 1);
  bakes.frame(); // the fake clock says the submit took 5 ms: one Frame of rest (M23 §9.3)
  assertEquals(source.renders, 1);
  bakes.frame();
  assertEquals(source.renders, 2);
  await settle();
  assertEquals([seen.length, bakes.stats.rendered, bakes.stats.resident], [2, 2, 2]);
});

Deno.test("a shared bake budget spent by another consumer holds the deferred bake (M23 §9.3)", async () => {
  const budget = new FrameBakeBudget();
  const { runner: bakes, source } = runner({ budget });
  bakes.acquire(GRAIN, () => {});
  await bakes.whenCached();
  bakes.startDeferred();
  budget.beginFrame();
  budget.spend(7); // an Impostor slice took 7 ms: this Frame closed, two rest Frames
  bakes.frame();
  assertEquals(source.renders, 0, "the Frame's budget is spent");
  for (let frame = 0; frame < 2; frame++) {
    budget.beginFrame();
    bakes.frame();
  }
  assertEquals(source.renders, 0, "the rest Frames hold every consumer");
  budget.beginFrame();
  bakes.frame();
  assertEquals(source.renders, 1);
  assertEquals(budget.restFrames, 1, "the runner spent its 5 ms from the shared budget");
});

Deno.test("cache hits are resident after whenCached; nothing is compiled or rendered", async () => {
  const first = runner();
  first.runner.acquire(GRAIN, () => {});
  await first.runner.whenIdle();
  const second = runner({ cache: Promise.resolve(first.cache) });
  const seen: Texture[] = [];
  second.runner.acquire(GRAIN, (texture) => seen.push(texture));
  await second.runner.whenCached();
  assertEquals(seen.length, 1);
  assertEquals([second.source.renders, second.source.warms], [0, 0]);
});

Deno.test("a new Level holds its misses until its warm-up; whenIdle renders them at once", async () => {
  let level = "yard";
  const { runner: bakes, source } = runner({ levelName: () => level });
  bakes.acquire(GRAIN, () => {});
  await bakes.whenCached();
  bakes.startDeferred();
  bakes.frame();
  await settle();
  assertEquals(source.renders, 1);
  level = "meadow";
  bakes.acquire(LUMPS, () => {});
  await settle(); // the lookup of the new Level's bake
  bakes.frame();
  assertEquals(source.renders, 1, "the new Level's warm-up has not let it go");
  await bakes.whenIdle();
  assertEquals(source.renders, 2);
  assertEquals(bakes.stats.resident, 2);
});

Deno.test("draining is true only while whenIdle renders the waiting bakes", async () => {
  const seenWhileRendering: boolean[] = [];
  const source = fakeSource();
  const render = source.render.bind(source);
  const { runner: bakes } = runner({
    source: {
      ...source,
      render(spec, values, sizePx) {
        seenWhileRendering.push(bakes.draining);
        return render(spec, values, sizePx);
      },
    },
  });
  assertEquals(bakes.draining, false);
  bakes.acquire(GRAIN, () => {});
  bakes.acquire(LUMPS, () => {});
  const idle = bakes.whenIdle();
  assertEquals(bakes.draining, true);
  await idle;
  assertEquals(bakes.draining, false);
  assertEquals(seenWhileRendering, [true, true]);
});

Deno.test("pending counts lookups, deferred misses and the bake in flight (M24 texture-bakes)", async () => {
  const { runner: bakes, source } = runner();
  assertEquals([bakes.pending, bakes.completed], [0, 0]);
  bakes.acquire(GRAIN, () => {});
  bakes.acquire(LUMPS, () => {});
  assertEquals(bakes.pending, 2, "both wait for their cache lookup");
  await bakes.whenCached();
  assertEquals([bakes.pending, bakes.completed], [2, 2], "two misses deferred, two lookups done");
  await bakes.whenIdle(); // drains: renders the deferred misses at once
  assertEquals([bakes.pending, bakes.completed, source.renders], [0, 4, 2]);
});

Deno.test("a miss first looked up after its Level's warm-up still renders in play", async () => {
  // An Open World: the start-up warm-up has no bake to look up; Chunks bring theirs later.
  const { runner: bakes, source } = runner({ levelName: () => "open-world" });
  await bakes.whenCached();
  bakes.startDeferred();
  bakes.acquire(GRAIN, () => {});
  await settle(); // the lookup misses and defers the bake
  bakes.frame();
  assertEquals(source.renders, 1, "the warm-up of this Level already let its misses go");
  await settle();
  assertEquals([bakes.pending, bakes.stats.resident], [0, 1]);
});

Deno.test("a bake is done when its pixels are shown, not when the cache stored them (M24 §3.4)", async () => {
  // The cache stores one put at a time; a put queued behind large Impostor atlases must not hold
  // the Texture Bakes (their drain is `texture-bakes`; the put is `generation-cache-writes`).
  const cache = memoryCache();
  let puts = 0;
  const stalled: GenerationCache = {
    stats: cache.stats,
    get: (namespace, key) => cache.get(namespace, key),
    put() {
      puts++;
      return new Promise<void>(() => {}); // never stored
    },
  };
  const { runner: bakes, source } = runner({ cache: Promise.resolve(stalled) });
  bakes.acquire(GRAIN, () => {});
  bakes.acquire(LUMPS, () => {});
  await bakes.whenIdle();
  assertEquals([bakes.pending, bakes.stats.resident, source.renders], [0, 2, 2]);
  assertEquals(puts, 2, "both bakes still go to the cache");
});
