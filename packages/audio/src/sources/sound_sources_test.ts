import { assert, assertEquals, assertRejects } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { renderSfx, sfxVariantSeed, SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
import { createAudioTestSimulation, spawnRaw } from "./audio_components_test_support.ts";
import { createFakeCore, createFakeSynthEnvironment } from "./fake_audio_test_support.ts";
import { createSoundSourcesWith } from "./sound_sources.ts";

function setup(synthWorklet = true) {
  const core = createFakeCore();
  const fake = createFakeSynthEnvironment();
  const myPop = { ...SHIPPED_SFX_PRESETS.pop, name: "myPop" };
  const clash = { ...SHIPPED_SFX_PRESETS.pop };
  const sources = createSoundSourcesWith(core, {
    sfxPresets: [myPop, clash],
    synthWorklet,
  }, { environment: fake.environment });
  return { core, fake, sources };
}

Deno.test("Game presets from options are defined; a clash is logged, not thrown", () => {
  const { core, sources } = setup();
  assert(sources.sfx.names().includes("myPop"));
  assertEquals(sources.sfx.get("myPop")!.name, "myPop");
  assert(core.warnings.some((w) => w.includes("TAE9807")));
});

Deno.test("sfx.render renders through the worklet path or at once on the fallback", async () => {
  for (const synthWorklet of [true, false]) {
    const { fake, sources } = setup(synthWorklet);
    const samples = await sources.sfx.render("plink", { seed: 4, sampleRate: 24000 });
    assertEquals(samples, renderSfx(SHIPPED_SFX_PRESETS.plink, { seed: 4, sampleRate: 24000 }));
    assertEquals(fake.offlineContexts.length, synthWorklet ? 1 : 0);
    const defaults = await sources.sfx.render("plink");
    assertEquals(
      defaults,
      renderSfx(SHIPPED_SFX_PRESETS.plink, { seed: sfxVariantSeed("plink", 0), sampleRate: 48000 }),
    );
    const error = await assertRejects(() => sources.sfx.render("nope"));
    assert(isToyArtError(error, "TAE9803"));
  }
});

Deno.test("sfxWorklet reports the render path and turns false when the worklet fails", async () => {
  assertEquals(setup(false).sources.sfxWorklet, false, "synthWorklet false: main thread");
  const { core, fake, sources } = setup(true);
  assertEquals(sources.sfxWorklet, true);
  await sources.sfx.render("plink", { seed: 4, sampleRate: 24000 });
  assertEquals(sources.sfxWorklet, true, "a worklet render keeps the worklet path");
  fake.failAddModule = true;
  const sim = createAudioTestSimulation();
  const pending = sources.sfx.render("plink", { seed: 4, sampleRate: 24000 });
  for (let frame = 0; frame < 4; frame++) {
    await Promise.resolve();
    sources.updateZones(sim.world);
  }
  const samples = await pending;
  assertEquals(samples, renderSfx(SHIPPED_SFX_PRESETS.plink, { seed: 4, sampleRate: 24000 }));
  assertEquals(sources.sfxWorklet, false, "the fallback rendered it");
  assert(core.warnings.some((w) => w.includes("TAE9808")));
});

Deno.test("sfxBuffer caches variants; updateZones pumps the fallback and applies the reverb", async () => {
  const { core, sources } = setup(false);
  const sim = createAudioTestSimulation();
  const pending = sources.sfxBuffer("myPop", 0, undefined);
  assert(pending instanceof Promise);
  for (let frame = 0; frame < 4; frame++) sources.updateZones(sim.world);
  await pending;
  assertEquals(sources.cachedVariants, 4);
  assertEquals(sources.reverbName, "feel");

  spawnRaw(sim.world, {
    transform: { position: { x: 0, y: 0, z: 0 } },
    reverbZone: { preset: "toyBox" },
  });
  sources.updateZones(sim.world);
  assertEquals(sources.reverbName, "toyBox");
  core.listener = { position: { x: 100, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 } };
  sources.updateZones(sim.world);
  assertEquals(sources.reverbName, "feel");
});

Deno.test("ambience beds resolve sfx, feel and audio Sound References", async () => {
  const { core, sources } = setup(false);
  const sim = createAudioTestSimulation();
  spawnRaw(sim.world, { transform: {}, ambienceZone: { bed: "feel.pickup" } });
  spawnRaw(sim.world, { transform: {}, ambienceZone: { bed: "audio.garden-bed" } });
  for (let frame = 0; frame < 6; frame++) {
    sources.updateZones(sim.world);
    await new Promise((done) => setTimeout(done, 0));
  }
  assertEquals(core.beds.length, 1, "the feel bed plays from the SFX cache");
  assertEquals(
    core.warnings.filter((w) => w.includes('"audio.garden-bed" could not load')).length,
    1,
    "audio beds load through the core's loadBuffer; a failed bed is not retried every Frame",
  );
});

Deno.test("start creates the live synth; dispose tears everything down", async () => {
  const { fake, sources } = setup();
  assertEquals(sources.synth.available, false);
  await sources.start();
  assertEquals(sources.synth.available, true);
  assertEquals(fake.workletNodes.length, 1);
  sources.dispose();
  assertEquals(sources.synth.available, false);
});
