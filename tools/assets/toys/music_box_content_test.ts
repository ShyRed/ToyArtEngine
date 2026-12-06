/**
 * The music box's generated content (M15 §12.1): the shop tune parses with the runtime parser and
 * maps to `musicBox`, `bass` and `feltDrums` through General MIDI; the waltz is in 3/4 with a tempo
 * change; the four stems are 2 bars at 120 BPM, mono 16 kHz 16-bit, under 160 KB, non-silent and
 * loop seamlessly; every sidecar validates and names the Asset IDs of `score.toy-band-stems`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { audioImportSettingsProblems } from "@toyart/assets";
import { midiToScore, parseMidi } from "@toyart/audio/runtime";
import {
  TOY_BAND_STEM_IDS,
  TOY_BAND_STEMS_SCORE,
} from "../../../apps/sandbox/src/levels/toy_band_stems.ts";
import { readAudioHeader } from "../audio_headers.ts";
import { readMidiHeader } from "../import_midi.ts";
import { parseSidecar } from "../sidecars.ts";
import { generateMusicBoxContent, type MusicBoxFile, STEM_MAX_BYTES } from "./music_box_content.ts";
import { renderStem, STEM_SAMPLE_RATE, STEM_SPECS, stemLength } from "./music_box_stems.ts";
import {
  musicBoxWaltzMidi,
  SHOP_TUNE_BPM,
  shopTuneMidi,
  WALTZ_BPM,
  WALTZ_SLOW_BPM,
} from "./music_box_tunes.ts";

const files = generateMusicBoxContent(() => "../../../../../schemas/asset-sidecar.schema.json");

/** The generated file of an Asset ID. */
function fileOf(asset: string): MusicBoxFile {
  const file = files.find((candidate) => candidate.asset === asset);
  assert(file !== undefined, `no generated file for ${asset}`);
  return file;
}

Deno.test("shop-tune: format 1, 108 BPM, music box, bass and felt drums through General MIDI", () => {
  const bytes = shopTuneMidi();
  assertEquals(readMidiHeader(bytes).format, 1);
  const song = parseMidi(bytes);
  assertEquals(song.tempos.map((tempo) => Math.round(tempo.bpm)), [SHOP_TUNE_BPM]);
  assertEquals(song.beatsPerBar, 4);
  const score = midiToScore(song, { name: "midi:midi.shop-tune" });
  const instruments = new Set(
    score.sections.flatMap((section) =>
      Object.values(section.notes ?? {}).flat().map((note) => note.instrument)
    ),
  );
  assertEquals([...instruments].sort(), ["bass", "feltDrums", "musicBox"]);
});

Deno.test("music-box-waltz: format 0 in 3/4 with a tempo change", () => {
  const bytes = musicBoxWaltzMidi();
  assertEquals(readMidiHeader(bytes).format, 0);
  const song = parseMidi(bytes);
  assertEquals(song.beatsPerBar, 3);
  assertEquals(song.tempos.map((tempo) => Math.round(tempo.bpm)), [WALTZ_BPM, WALTZ_SLOW_BPM]);
  const score = midiToScore(song);
  assertEquals(score.beatsPerBar, 3);
  assertEquals(score.tempoChanges?.length, 1);
});

Deno.test("the four stems: 2 bars at 120 BPM, mono 16 kHz 16-bit, under 160 KB, sidecars valid", () => {
  for (const [layer, asset] of Object.entries(TOY_BAND_STEM_IDS)) {
    const file = fileOf(asset);
    assert(file.bytes.length < STEM_MAX_BYTES, `${asset}: ${file.bytes.length} bytes`);
    const header = readAudioHeader(file.bytes, ".wav");
    assertEquals([header.channels, header.sampleRate], [1, STEM_SAMPLE_RATE], asset);
    assertEquals(file.bytes.length, 44 + stemLength() * 2, `${layer}: 4 s of 16-bit samples`);
    const sidecar = parseSidecar(file.sidecarPath, file.sidecarText);
    assertEquals(sidecar.asset, asset);
    const settings = sidecar.import;
    assert(settings !== undefined && "audio" in settings, `${asset} has import.audio`);
    assertEquals(audioImportSettingsProblems(settings.audio, "import.audio"), []);
  }
});

Deno.test("the stems are non-silent and loop without a seam", () => {
  for (const spec of STEM_SPECS) {
    const samples = renderStem(spec);
    const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    assert(Math.abs(peak - spec.peak) < 1e-6, `${spec.layer} peak ${peak}`);
    // The wrap-around keeps the last and first samples close: no click at the loop point.
    const seam = Math.abs(samples[samples.length - 1] - samples[0]);
    assert(seam < 0.2, `${spec.layer} seam ${seam}`);
  }
});

Deno.test("score.toy-band-stems names exactly the generated stems; MIDI sidecars hold only the ID", () => {
  const stems = TOY_BAND_STEMS_SCORE.sections[0].stems ?? {};
  assertEquals(Object.values(stems).sort(), Object.values(TOY_BAND_STEM_IDS).sort());
  assertEquals(
    STEM_SPECS.map((spec) => spec.layer),
    TOY_BAND_STEMS_SCORE.layers.map((l) => l.name),
  );
  for (const asset of ["midi.shop-tune", "midi.music-box-waltz"]) {
    const sidecar = parseSidecar(fileOf(asset).sidecarPath, fileOf(asset).sidecarText);
    assertEquals(sidecar.asset, asset);
    assertEquals(sidecar.import, undefined);
  }
});

Deno.test("generation is deterministic", () => {
  const again = generateMusicBoxContent(() => "../../../../../schemas/asset-sidecar.schema.json");
  assertEquals(again.map((file) => file.bytes), files.map((file) => file.bytes));
});
