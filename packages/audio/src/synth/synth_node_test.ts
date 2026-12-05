import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { renderSfx, SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
import { createFakeCore, createFakeSynthEnvironment } from "../sources/fake_audio_test_support.ts";
import { SfxPresetRegistry } from "./sfx_presets.ts";
import { LiveSynth } from "./synth_node.ts";

Deno.test("the live synth plays nothing before start, then posts play messages per bus", async () => {
  const core = createFakeCore();
  const fake = createFakeSynthEnvironment();
  const synth = new LiveSynth(core, new SfxPresetRegistry(), fake.environment, true);
  assertEquals(synth.available, false);
  assertEquals(synth.play("boing"), 0);

  assert(await synth.start());
  assertEquals(synth.available, true);
  assertEquals(core.fakeContext.addedModules, ["test://toy-synth-processor.js"]);
  assertEquals(fake.workletNodes.length, 1, "the sfx node exists at the unlock");
  const sfxNode = fake.workletNodes[0];
  assertEquals(sfxNode.options.processorOptions, { mode: "live" });
  assert(sfxNode.outputs.has(core.buses.sfx));

  core.fakeContext.setTime(0.5);
  const id = synth.play("boing", { seed: 9, gainDb: -6 });
  assert(id > 0);
  const message = sfxNode.messages[0] as Record<string, unknown>;
  assertEquals(message.type, "play");
  const expected = renderSfx(SHIPPED_SFX_PRESETS.boing, { seed: 9, sampleRate: 48000 });
  assertEquals(message.samples, expected, "rendered on the main thread, seed 9");
  assertEquals(sfxNode.transfers[0], [(message.samples as Float32Array).buffer], "transferred");
  assertEquals(message.atFrame, 24000);
  assert(Math.abs((message.gain as number) - 0.501187) < 1e-5);

  const uiId = synth.play("uiClick", { bus: "ui" });
  assert(uiId > id);
  assertEquals(fake.workletNodes.length, 2);
  assert(fake.workletNodes[1].outputs.has(core.buses.ui));

  assertEquals(synth.play("nope"), 0);
  assertEquals(synth.play("nope"), 0);
  assertEquals(core.warnings.filter((w) => w.includes("TAE9803")).length, 1, "warned once");
  synth.dispose();
  assertEquals(synth.available, false);
  assertEquals(sfxNode.outputs.size, 0, "disconnected");
});

Deno.test("the live synth stays unavailable on the fallback path or when addModule fails", async () => {
  const core = createFakeCore();
  const fake = createFakeSynthEnvironment();
  const disabled = new LiveSynth(core, new SfxPresetRegistry(), fake.environment, false);
  assertEquals(await disabled.start(), false);
  core.fakeContext.failAddModule = true;
  const failing = new LiveSynth(core, new SfxPresetRegistry(), fake.environment, true);
  assertEquals(await failing.start(), false);
  assertEquals(failing.available, false);
  assertEquals(failing.play("boing"), 0);
});

Deno.test("a dispose while addModule loads leaves no live node behind", async () => {
  const core = createFakeCore();
  const fake = createFakeSynthEnvironment();
  const synth = new LiveSynth(core, new SfxPresetRegistry(), fake.environment, true);
  const starting = synth.start();
  synth.dispose();
  assertEquals(await starting, false);
  assertEquals(synth.available, false);
  assertEquals(fake.workletNodes.length, 0, "no node is created after dispose");
});

Deno.test("an invalid variation throws TAE7950 before anything is posted", async () => {
  const core = createFakeCore();
  const fake = createFakeSynthEnvironment();
  const synth = new LiveSynth(core, new SfxPresetRegistry(), fake.environment, true);
  assert(await synth.start());
  const error = assertThrows(() => synth.play("boing", { variation: { pitchScale: 8 } }));
  assert(isToyArtError(error) && error.code === "TAE7950", String(error));
  assertEquals(fake.workletNodes[0].messages.length, 0);
});
