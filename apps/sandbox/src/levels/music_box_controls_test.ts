/**
 * The music box panel's controls (M15 §12.1) against a fake music API: intensity, style, the
 * procedural / stems switch, sections, MIDI by Asset ID and by bytes, and the readout text.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { MusicLayerInfo } from "@toyart/engine";
import {
  MusicBoxControls,
  type MusicBoxMusic,
  PROCEDURAL_SECTIONS,
  STEM_SECTIONS,
} from "./music_box_controls.ts";
import { TOY_BAND_STEMS_SCORE_NAME } from "./toy_band_stems.ts";

/** A fake music API that records its calls. */
function fakeMusic() {
  const calls: string[] = [];
  const clock = { running: false, bpm: 120, beatsPerBar: 4, beat: Number.NaN };
  let layers: MusicLayerInfo[] = [];
  const music = {
    intensity: 0,
    section: null as string | null,
    score: null as string | null,
    clock: clock as unknown as MusicBoxMusic["clock"],
    layers: () => layers,
    playStyle: (style?: string) => calls.push(`style ${style}`),
    playScore: (score: unknown) => calls.push(`score ${String(score)}`),
    playMidi: (midi: string | Uint8Array) =>
      calls.push(typeof midi === "string" ? `midi ${midi}` : `midi bytes ${midi.length}`),
    setSection: (name: string) => calls.push(`section ${name}`),
  } as unknown as MusicBoxMusic;
  return {
    music,
    calls,
    clock,
    setLayers(list: MusicLayerInfo[]) {
      layers = list;
    },
  };
}

Deno.test("the controls drive game.audio.music", () => {
  const fake = fakeMusic();
  const controls = new MusicBoxControls(fake.music);
  controls.setIntensity(0.65);
  assertEquals(fake.music.intensity, 0.65);
  controls.setStyle("bouncy-meadow");
  assertEquals(controls.sections(), PROCEDURAL_SECTIONS);
  controls.setMode("stems");
  assertEquals(controls.sections(), STEM_SECTIONS);
  controls.setStyle("cozy-village"); // stems mode: remembered, not played
  controls.setSection("A");
  controls.setMode("procedural");
  controls.playMidiAsset("midi.shop-tune");
  controls.playMidiBytes(new Uint8Array(14));
  assertEquals(fake.calls, [
    "style bouncy-meadow",
    `score ${TOY_BAND_STEMS_SCORE_NAME}`,
    "section A",
    "style cozy-village",
    "midi midi.shop-tune",
    "midi bytes 14",
  ]);
});

Deno.test("the readout shows bar, beat, section and active layers", () => {
  const fake = fakeMusic();
  const controls = new MusicBoxControls(fake.music);
  assertEquals(controls.readout(), "no music");
  Object.assign(fake.clock, { running: true, beat: 9.4 });
  (fake.music as { section: string | null }).section = "A2";
  fake.setLayers([
    { name: "base", active: true, override: null, threshold: 0 },
    { name: "rhythm", active: false, override: null, threshold: 0.2 },
    { name: "world", active: true, override: true, threshold: null },
  ]);
  assertEquals(controls.readout(), "bar 3 · beat 2 · section A2 · layers base, world");
  fake.setLayers([]);
  assertEquals(controls.readout(), "bar 3 · beat 2 · section A2 · layers none");
});
