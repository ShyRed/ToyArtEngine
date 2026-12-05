/**
 * The sound garden's generated audio (M14 §17.1): both WAVs read back through the importer's
 * header reader with the promised format, stay under 400 KB, loop without a seam and carry
 * sidecars whose `import.audio` validates; the tune spans whole bars at 96 BPM.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { audioImportSettingsProblems } from "@toyart/assets";
import { readAudioHeader } from "../audio_headers.ts";
import { parseSidecar } from "../sidecars.ts";
import {
  GARDEN_AUDIO_MAX_BYTES,
  type GardenAudioFile,
  generateGardenAudio,
} from "./garden_audio.ts";
import { GARDEN_BED_SAMPLE_RATE, GARDEN_BED_SECONDS, renderGardenBed } from "./garden_bed.ts";
import {
  GARDEN_MUSIC_BARS,
  GARDEN_MUSIC_BPM,
  GARDEN_MUSIC_SAMPLE_RATE,
  gardenMusicLength,
  renderGardenMusic,
} from "./garden_music.ts";
import { encodeWavMono16, toPcm16 } from "./wav_encode.ts";

const files = generateGardenAudio(() => "../../../../schemas/asset-sidecar.schema.json");

/** Largest magnitude of `samples`. */
function peakOf(samples: Float32Array): number {
  return samples.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);
}

/** The `import.audio` block of a generated sidecar. */
function audioSettingsOf(file: GardenAudioFile): unknown {
  const settings = parseSidecar(file.sidecarPath, file.sidecarText).import;
  return settings !== undefined && "audio" in settings ? settings.audio : undefined;
}

Deno.test("toPcm16 clamps and rounds", () => {
  assertEquals([toPcm16(0), toPcm16(1), toPcm16(-1), toPcm16(2), toPcm16(-3)], [
    0,
    32767,
    -32767,
    32767,
    -32767,
  ]);
  assertEquals(toPcm16(0.5), 16384);
});

Deno.test("encodeWavMono16 writes a 44-byte header and 2 bytes per sample", () => {
  const bytes = encodeWavMono16(new Float32Array([0, 0.5, -0.5]), 8000);
  assertEquals(bytes.length, 44 + 6);
  const header = readAudioHeader(bytes, ".wav");
  assertEquals(header.channels, 1);
  assertEquals(header.sampleRate, 8000);
});

Deno.test("the two WAVs: mono, the promised rate and length, under 400 KB, sidecars valid", () => {
  assertEquals(files.map((file) => file.path), [
    "apps/sandbox/content/source/audio/garden-bed.wav",
    "apps/sandbox/content/source/audio/garden-music.wav",
  ]);
  const [bed, music] = files.map((file) => readAudioHeader(file.bytes, ".wav"));
  assertEquals([bed.mime, bed.channels, bed.sampleRate], ["audio/wav", 1, GARDEN_BED_SAMPLE_RATE]);
  assertAlmostEquals(bed.durationS, GARDEN_BED_SECONDS, 1e-6);
  assertEquals([music.channels, music.sampleRate], [1, GARDEN_MUSIC_SAMPLE_RATE]);
  assertAlmostEquals(music.durationS, GARDEN_MUSIC_BARS * 4 * 60 / GARDEN_MUSIC_BPM, 1e-6);
  for (const file of files) {
    assert(file.bytes.length < GARDEN_AUDIO_MAX_BYTES, `${file.path}: ${file.bytes.length} B`);
    assertEquals(audioImportSettingsProblems(audioSettingsOf(file), "import.audio"), []);
  }
  const ids = files.map((file) => parseSidecar(file.sidecarPath, file.sidecarText).asset);
  assertEquals(ids, ["audio.garden-bed", "audio.garden-music"]);
  assertEquals(audioSettingsOf(files[1]), { bus: "music", loop: true, bpm: 96, beatsPerBar: 4 });
});

Deno.test("the bed loops without a seam and is not silent", () => {
  const bed = renderGardenBed();
  assertEquals(bed.length, GARDEN_BED_SECONDS * GARDEN_BED_SAMPLE_RATE);
  const step = (i: number, j: number) => Math.abs(bed[i] - bed[j]);
  // The jump from the last sample to the first is no larger than the largest step inside the file.
  let largest = 0;
  for (let i = 1; i < bed.length; i++) largest = Math.max(largest, step(i, i - 1));
  assert(step(0, bed.length - 1) <= largest, `seam ${step(0, bed.length - 1)} > ${largest}`);
  assert(largest > 0, "silent bed");
  assertAlmostEquals(peakOf(bed), 0.5, 1e-6);
});

Deno.test("the tune spans whole bars, is not silent and renders the same twice", () => {
  const music = renderGardenMusic();
  assertEquals(music.length, gardenMusicLength());
  assertEquals(music.length, 160_000); // 16 beats of 0.625 s at 16 kHz
  assertAlmostEquals(peakOf(music), 0.7, 1e-6);
  assertEquals(renderGardenMusic(), music);
});
