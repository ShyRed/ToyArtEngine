/**
 * Mixer gain stages, graph, mono stage and zone low-pass on the fake context (M14 contract §5.2,
 * §5.5, §19.2).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createFakeAudioContext } from "../../testing.ts";
import type { FakeAudioNode, FakeAudioParam, FakeGainNode } from "../testing/fake_nodes.ts";
import { LIMITER, LOWPASS_OPEN_HZ } from "../audio_constants.ts";
import { combineLowpass, dbToGain, effectiveBusDb, gainToDb } from "./gain_math.ts";
import { createMixer } from "./mixer.ts";

const FEEL = {
  reverb: { decayS: 1, wet: 0.1 },
  buses: { music: 1, sfx: -2, ui: 0, ambience: -3 },
  listener: "target" as const,
  stereoWidth: 1,
  sfx: { pitchSemitones: 0, roles: {} },
};

Deno.test("gain math converts dB and combines the stages", () => {
  assertAlmostEquals(dbToGain(-6), 0.501187, 1e-6);
  assertEquals(dbToGain(-Infinity), 0);
  assertEquals(gainToDb(0), -Infinity);
  assertAlmostEquals(gainToDb(0.5), -6.0206, 1e-4);
  const stages = { settingsVolume: 0.5, feelDb: 1, gameDb: -2, snapshotDb: -6, muted: false };
  assertAlmostEquals(effectiveBusDb(stages), -6.0206 + 1 - 2 - 6, 1e-4);
  assertEquals(effectiveBusDb({ ...stages, muted: true }), -Infinity);
  assertEquals(effectiveBusDb({ ...stages, settingsVolume: 0 }), -Infinity);
  assertEquals(combineLowpass(0, 0, 22000), 22000);
  assertEquals(combineLowpass(1200, 700, 22000), 700);
  assertEquals(combineLowpass(0, 900, 22000), 900);
});

Deno.test("every non-master Bus runs input → duck → low-pass → volume → master", () => {
  const context = createFakeAudioContext();
  const mixer = createMixer(context.asContext());
  const master = mixer.buses.master.input as unknown as FakeAudioNode;
  const destination = context.destination;
  for (const name of ["music", "sfx", "ui", "ambience", "voice"] as const) {
    const bus = mixer.buses[name];
    const input = bus.input as unknown as FakeAudioNode;
    assert(input.outputs.has(bus.duck as unknown as FakeAudioNode));
    assert(input.reaches(master), `${name} reaches master`);
    assertEquals(bus.lowpass!.frequency.value, LOWPASS_OPEN_HZ);
  }
  assert(master.reaches(destination));
  assert((mixer.reverbReturn as unknown as FakeAudioNode) === master);
  assertEquals(mixer.master.limiter.threshold.value, LIMITER.thresholdDb);
  assertEquals(mixer.master.limiter.ratio.value, LIMITER.ratio);
});

Deno.test("effective Bus gain is settings × feel × game × snapshot, ramped", () => {
  const context = createFakeAudioContext();
  const mixer = createMixer(context.asContext());
  const music = mixer.bus("music");
  // Default settings volume of music is 0.8.
  assertAlmostEquals(music.effectiveDb, gainToDb(0.8), 1e-9);
  mixer.applySettings({ volumes: { music: 0.5 } });
  mixer.setFeel(FEEL);
  music.volumeDb = -2;
  mixer.setSnapshot("pause", { fadeS: 0 });
  const expected = gainToDb(0.5) + 1 - 2 - 6;
  assertAlmostEquals(music.effectiveDb, expected, 1e-9);
  const volume = music.volume as unknown as FakeGainNode;
  assertAlmostEquals(volume.gain.valueAt(1), dbToGain(expected), 1e-6);
  music.muted = true;
  assertEquals(music.effectiveDb, -Infinity);
  assertAlmostEquals(volume.gain.valueAt(2), 0, 1e-6);
  music.muted = false;
  mixer.applySettings({ volumes: { music: 0 } });
  assertEquals(music.effectiveDb, -Infinity);
});

Deno.test("Game trims ramp with setTargetAtTime over MIX_RAMP_S", () => {
  const context = createFakeAudioContext();
  const mixer = createMixer(context.asContext());
  const sfx = mixer.bus("sfx");
  context.setTime(1);
  sfx.volumeDb = -12;
  const volume = sfx.volume as unknown as FakeGainNode;
  assertAlmostEquals(volume.gain.valueAt(1), 1, 1e-9);
  // Within 5 % of the change after MIX_RAMP_S (time constant = ramp / 3).
  const settled = volume.gain.valueAt(1.05);
  assert(Math.abs(settled - dbToGain(-12)) < 0.05 * (1 - dbToGain(-12)));
});

Deno.test("mono switches the master mono stage to one explicit channel", () => {
  const context = createFakeAudioContext();
  const mixer = createMixer(context.asContext());
  assertEquals(mixer.master.monoStage.channelCountMode, "max");
  mixer.mono = true;
  assertEquals(mixer.master.monoStage.channelCount, 1);
  assertEquals(mixer.master.monoStage.channelCountMode, "explicit");
  mixer.applySettings({ mono: false });
  assertEquals(mixer.mono, false);
  assertEquals(mixer.master.monoStage.channelCountMode, "max");
});

Deno.test("the zone low-pass applies to sfx, ambience and voice and combines with a snapshot", () => {
  const context = createFakeAudioContext();
  const mixer = createMixer(context.asContext());
  mixer.setZoneLowpass(900);
  assertEquals(mixer.bus("sfx").lowpassHz, 900);
  assertEquals(mixer.bus("voice").lowpassHz, 900);
  assertEquals(mixer.bus("music").lowpassHz, LOWPASS_OPEN_HZ);
  mixer.setSnapshot("underwater", { fadeS: 0 });
  assertEquals(mixer.bus("sfx").lowpassHz, 700);
  assertEquals(mixer.bus("music").lowpassHz, 1500);
  mixer.setZoneLowpass(0);
  assertEquals(mixer.bus("ambience").lowpassHz, 700);
  const frequency = mixer.bus("ambience").lowpass!.frequency as unknown as FakeAudioParam;
  assertAlmostEquals(frequency.valueAt(5), 700, 1e-6);
});
