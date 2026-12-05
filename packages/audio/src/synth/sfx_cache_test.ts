import { assert, assertEquals, assertNotStrictEquals, assertRejects } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import type { SfxPreset } from "@toyart/procgen";
import { renderSfx, sfxVariantSeed, SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
import type { FakeAudioBuffer, FakeAudioWorkletNode } from "../../testing.ts";
import { createFakeCore, createFakeSynthEnvironment } from "../sources/fake_audio_test_support.ts";
import { ProcessorFailed, SfxRenderer } from "./offline_render.ts";
import { SFX_VARIANTS, SfxCache, variationKey } from "./sfx_cache.ts";
import { SfxPresetRegistry } from "./sfx_presets.ts";

function setup(useWorklet = true) {
  const core = createFakeCore();
  const fake = createFakeSynthEnvironment();
  const presets = new SfxPresetRegistry();
  const renderer = new SfxRenderer({
    context: core.context,
    log: core.log,
    useWorklet,
    environment: fake.environment,
  });
  const cache = new SfxCache(presets, renderer, 48000);
  return { core, fake, presets, renderer, cache };
}

async function resolve(value: AudioBuffer | Promise<AudioBuffer>): Promise<FakeAudioBuffer> {
  return (await value) as unknown as FakeAudioBuffer;
}

Deno.test("variationKey treats defaults alike and distinguishes the rest", () => {
  assertEquals(variationKey(undefined), variationKey({}));
  assertEquals(variationKey({ pitchScale: 1, decayScale: 1, gainDb: 0 }), variationKey(undefined));
  assert(variationKey({ pitchScale: 1.8 }) !== variationKey(undefined));
  assert(variationKey({ pitchScale: 1.8 }) !== variationKey({ decayScale: 1.8 }));
});

Deno.test("the first request renders four seeded variants offline through toy-synth", async () => {
  const { fake, cache } = setup();
  const pending = cache.buffer("boing", 5, undefined);
  assert(pending instanceof Promise, "not rendered yet");
  assertEquals(fake.offlineContexts.length, SFX_VARIANTS);
  const buffer = await resolve(pending);
  for (let i = 0; i < SFX_VARIANTS; i++) {
    const context = fake.offlineContexts[i];
    assertEquals(context.addedModules, ["test://toy-synth-processor.js"]);
    const node = fake.workletNodes[i] as FakeAudioWorkletNode;
    assertEquals(node.options.outputChannelCount, [1]);
    assertEquals(node.options.processorOptions, {
      mode: "render",
      preset: SHIPPED_SFX_PRESETS.boing,
      seed: sfxVariantSeed("boing", i),
      variation: undefined,
    });
    assert(node.outputs.has(context.destination));
  }
  const expected = renderSfx(SHIPPED_SFX_PRESETS.boing, {
    seed: sfxVariantSeed("boing", 5 % 4),
    sampleRate: 48000,
  });
  assertEquals(buffer.getChannelData(0), expected, "variant seed % 4, identical to renderSfx");
  await cache.preload("boing");
  assertEquals(cache.count, SFX_VARIANTS);
  const again = cache.buffer("boing", 1, undefined);
  assert(!(again instanceof Promise), "cached buffers come back synchronously");
  assertEquals(fake.offlineContexts.length, SFX_VARIANTS, "no second render");
});

Deno.test("each variation is its own cache entry", async () => {
  const { fake, cache } = setup();
  const plain = await resolve(cache.buffer("woodClack", 0, undefined));
  const ceramic = await resolve(cache.buffer("woodClack", 0, { pitchScale: 1.8, decayScale: 1.5 }));
  assertEquals(fake.offlineContexts.length, 2 * SFX_VARIANTS);
  assertNotStrictEquals(plain, ceramic);
  assert(ceramic.length > plain.length, "decayScale lengthens the render");
  await resolve(cache.buffer("woodClack", 2, {}));
  assertEquals(fake.offlineContexts.length, 2 * SFX_VARIANTS, "{} is the default variation");
});

Deno.test("redefining a Game preset drops its variants; unknown names fail with TAE9803", async () => {
  const { cache, presets } = setup();
  const preset: SfxPreset = { ...SHIPPED_SFX_PRESETS.pop, name: "myPop" };
  presets.define(preset);
  await cache.preload("myPop");
  assertEquals(cache.count, SFX_VARIANTS);
  presets.define({ ...preset, jitter: { pitch: 0, volumeDb: 0 } });
  assertEquals(cache.count, 0);
  const error = await assertRejects(() => resolve(cache.buffer("nope", 0, undefined)));
  assert(isToyArtError(error, "TAE9803"), String(error));
});

Deno.test("the fallback renders one variant per Frame on the main thread", async () => {
  const { fake, renderer, cache, core } = setup(false);
  assertEquals(renderer.workletActive, false);
  assertEquals(core.warnings, [], "synthWorklet: false warns nothing");
  const pending = cache.buffer("plink", 2, undefined);
  assertEquals(fake.offlineContexts.length, 0);
  assertEquals(renderer.pendingFallback, SFX_VARIANTS);
  renderer.pump();
  assertEquals(renderer.pendingFallback, SFX_VARIANTS - 1);
  renderer.pump();
  renderer.pump();
  assertEquals(cache.count, 0, "promises settle after the Frame");
  const buffer = await resolve(pending);
  assertEquals(
    buffer.getChannelData(0),
    renderSfx(SHIPPED_SFX_PRESETS.plink, { seed: sfxVariantSeed("plink", 2), sampleRate: 48000 }),
  );
  renderer.pump();
  await cache.preload("plink");
  assertEquals(cache.count, SFX_VARIANTS);
});

Deno.test("a rejected addModule switches to the fallback with TAE9808 once", async () => {
  const { fake, renderer, cache, core } = setup();
  fake.failAddModule = true;
  const pending = cache.buffer("pop", 0, undefined);
  // Let the rejected addModule calls settle.
  await new Promise((done) => setTimeout(done, 0));
  assertEquals(renderer.pendingFallback, SFX_VARIANTS);
  assertEquals(renderer.workletActive, false);
  assertEquals(core.warnings.length, 1);
  assert(core.warnings[0].includes("TAE9808"), core.warnings[0]);
  for (let i = 0; i < SFX_VARIANTS; i++) renderer.pump();
  assertEquals((await resolve(pending)).length > 0, true);
  cache.buffer("boing", 0, undefined);
  assertEquals(fake.offlineContexts.length, SFX_VARIANTS, "no more offline contexts");
});

Deno.test("no worklet in the environment: fallback from the start, TAE9808", () => {
  const core = createFakeCore();
  const renderer = new SfxRenderer({
    context: core.context,
    log: core.log,
    useWorklet: true,
    environment: { moduleUrl: "x", createOfflineContext: null, createWorkletNode: null },
  });
  assertEquals(renderer.workletActive, false);
  assert(core.warnings[0].includes("TAE9808"));
});

Deno.test("an invalid variation raises TAE7950 on both paths and caches nothing", async () => {
  for (const useWorklet of [true, false]) {
    const { fake, renderer, cache, core } = setup(useWorklet);
    const variation = { pitchScale: 8 };
    const error = await assertRejects(() => resolve(cache.buffer("boing", 0, variation)));
    assert(isToyArtError(error) && error.code === "TAE7950", String(error));
    await assertRejects(() => cache.preload("boing", { decayScale: NaN }));
    await assertRejects(() => renderer.render(SHIPPED_SFX_PRESETS.boing, 1, variation, 48000));
    assertEquals(fake.offlineContexts.length, 0, "no offline context is built");
    assertEquals(renderer.pendingFallback, 0, "nothing is queued");
    assertEquals(cache.count, 0);
    assertEquals(renderer.workletActive, useWorklet, "the renderer keeps its path");
    assertEquals(core.warnings, [], "no TAE9808");
  }
});

Deno.test("a processorerror rejects the offline render instead of resolving silence", async () => {
  const { renderer, core } = setup();
  // A preset the DSP rejects but the main-thread check (options only) lets through.
  const broken = { ...SHIPPED_SFX_PRESETS.boing, layers: [] } as unknown as SfxPreset;
  await assertRejects(() => renderer.render(broken, 1, undefined, 48000), ProcessorFailed);
  assertEquals(renderer.workletActive, true, "a processor error does not switch to the fallback");
  assertEquals(core.warnings, []);
});
