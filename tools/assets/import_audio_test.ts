/**
 * The audio import (M14 §4.3, §19.2): grouping by folder and stem with the OGG, MP3, WAV
 * preference, byte-for-byte copies with alternates and header meta, the accepted sidecar names, a
 * second run that changes nothing, and TAE7111-TAE7114.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { AudioMeta } from "@toyart/assets";
import { mp3File, oggFile, wavFile } from "./audio_fixtures.ts";
import { sha256 } from "./content_files.ts";
import {
  audioBitrateKbps,
  audioSidecarCandidates,
  groupAudioSources,
  importAudio,
} from "./import_audio.ts";
import { importProject } from "./import_project.ts";
import { REPOSITORY_ROOT } from "./projects.ts";
import { createFixtureProject, removeFixture } from "./test_fixtures.ts";

const OPTIONS = { check: false, migrate: false, schemasRoot: REPOSITORY_ROOT };

/** One second of each encoding. */
const ONE_SECOND = {
  ogg: oggFile({ sampleRate: 48_000, channels: 1, lastGranule: 48_000n }),
  mp3: mp3File({ sampleRate: 48_000, bitrate: 64, mono: true, xingFrames: 41, frames: 2 }),
  wav: wavFile({ frames: 48_000 }),
};

Deno.test("groupAudioSources: same folder and stem is one Asset, files in OGG, MP3, WAV order", () => {
  const groups = groupAudioSources([
    "source/b/squeak.wav",
    "source/a/squeak.wav",
    "source/a/squeak.ogg",
    "source/a/squeak.MP3",
    "source/a/hop.wav",
    "source/a/notes.txt",
  ]);
  assertEquals(groups, [
    { stemPath: "source/a/hop", files: ["source/a/hop.wav"] },
    {
      stemPath: "source/a/squeak",
      files: ["source/a/squeak.ogg", "source/a/squeak.MP3", "source/a/squeak.wav"],
    },
    { stemPath: "source/b/squeak", files: ["source/b/squeak.wav"] },
  ]);
  assertEquals(audioSidecarCandidates(groups[1]), [
    "source/a/squeak.ogg.asset.json",
    "source/a/squeak.asset.json",
    "source/a/squeak.MP3.asset.json",
    "source/a/squeak.wav.asset.json",
  ]);
});

Deno.test("importAudio: copies, alternates with their own hashes, meta of the first file", async () => {
  const group = { stemPath: "s/squeak", files: ["s/squeak.ogg", "s/squeak.mp3", "s/squeak.wav"] };
  const bytesOf = new Map([
    ["s/squeak.ogg", ONE_SECOND.ogg],
    ["s/squeak.mp3", ONE_SECOND.mp3],
    ["s/squeak.wav", ONE_SECOND.wav],
  ]);
  const result = await importAudio({ id: "audio.squeak", group, bytesOf, settings: { bus: "ui" } });
  assertEquals(result.errors, []);
  assertEquals(result.warnings, []);
  const entry = result.entry!;
  assertEquals([entry.type, entry.file, entry.size], [
    "audio",
    "imported/audio.squeak.ogg",
    ONE_SECOND.ogg.length,
  ]);
  assertEquals(entry.hash, await sha256(ONE_SECOND.ogg));
  assertEquals(entry.meta, {
    mime: "audio/ogg",
    durationS: 1,
    sampleRate: 48_000,
    channels: 1,
    bitrateKbps: audioBitrateKbps(ONE_SECOND.ogg.length, 1),
  });
  assertEquals(entry.import, { audio: { bus: "ui" } });
  assertEquals(entry.alternates?.map((alternate) => [alternate.file, alternate.mime]), [
    ["imported/audio.squeak.mp3", "audio/mpeg"],
    ["imported/audio.squeak.wav", "audio/wav"],
  ]);
  assertEquals(entry.alternates?.[1].hash, await sha256(ONE_SECOND.wav));
  assertEquals(result.writes.map((write) => write.file), [
    "imported/audio.squeak.ogg",
    "imported/audio.squeak.mp3",
    "imported/audio.squeak.wav",
  ]);
  assert(result.writes[2].bytes === ONE_SECOND.wav, "copied byte for byte");
});

Deno.test("audioBitrateKbps: round(size × 8 / durationS / 1000), unknown without a duration", () => {
  assertEquals(audioBitrateKbps(16_000, 1), 128);
  assertEquals(audioBitrateKbps(96_000, 2), 384);
  assertEquals(audioBitrateKbps(10_063, 1), 81); // 80.504 rounds up
  assertEquals(audioBitrateKbps(1000, 0), undefined);
  assertEquals(audioBitrateKbps(1000, Number.NaN), undefined);
});

Deno.test("importAudio: bitrateKbps of the file and of every alternate (Asset Manifest v5)", async () => {
  const group = { stemPath: "s/hop", files: ["s/hop.ogg", "s/hop.mp3", "s/hop.wav"] };
  const bytesOf = new Map([
    ["s/hop.ogg", ONE_SECOND.ogg],
    ["s/hop.mp3", ONE_SECOND.mp3],
    ["s/hop.wav", ONE_SECOND.wav],
  ]);
  const result = await importAudio({ id: "audio.hop", group, bytesOf, settings: undefined });
  const entry = result.entry!;
  const meta = entry.meta as AudioMeta;
  assertEquals(meta.bitrateKbps, Math.round((ONE_SECOND.ogg.length * 8) / meta.durationS / 1000));
  const wav = entry.alternates![1];
  // One second of 48 kHz mono 16-bit samples is 768 kbit/s, plus the header.
  assertEquals(wav.bitrateKbps, Math.round((ONE_SECOND.wav.length * 8) / 1000));
  assert(wav.bitrateKbps! >= 768, String(wav.bitrateKbps));
  assert(entry.alternates![0].bitrateKbps !== undefined, "the MP3 alternate has a bitrate");
});

Deno.test("importAudio: TAE7111 unreadable, TAE7112 channels, TAE7113 durations (warning)", async () => {
  const run = (files: Record<string, Uint8Array>) =>
    importAudio({
      id: "audio.x",
      group: groupAudioSources(Object.keys(files))[0],
      bytesOf: new Map(Object.entries(files)),
      settings: undefined,
    });
  const unreadable = await run({ "x.ogg": new Uint8Array(10) });
  assertEquals(unreadable.errors.map((error) => error.code), ["TAE7111"]);
  assert(unreadable.errors[0].what.includes('"x.ogg"'), unreadable.errors[0].what);
  assertEquals(unreadable.entry, null);
  const surround = await run({ "x.wav": wavFile({ channels: 6 }) });
  assertEquals(surround.errors.map((error) => error.code), ["TAE7112"]);
  const mismatch = await run({ "x.ogg": ONE_SECOND.ogg, "x.wav": wavFile({ frames: 52_000 }) });
  assertEquals(mismatch.errors, []);
  assertEquals(mismatch.warnings.map((warning) => warning.code), ["TAE7113"]);
  const close = await run({ "x.ogg": ONE_SECOND.ogg, "x.wav": wavFile({ frames: 50_000 }) });
  assertEquals(close.warnings, []);
});

Deno.test("a Project import: one Asset per stem, a stem sidecar with import.audio, a quiet rerun", async () => {
  const fixture = await createFixtureProject({
    "source/audio/squeak.ogg": ONE_SECOND.ogg,
    "source/audio/squeak.wav": ONE_SECOND.wav,
    "source/audio/squeak.asset.json": JSON.stringify({
      type: "assetSidecar",
      formatVersion: 1,
      asset: "audio.toy-squeak",
      import: { audio: { bus: "sfx", caption: "caption.squeak", maxVoices: 4 } },
    }),
    "source/audio/hop.mp3": ONE_SECOND.mp3,
  });
  try {
    const first = await importProject(fixture.project, OPTIONS);
    assertEquals(first.errors.map((error) => error.message), []);
    assertEquals(Object.keys(first.manifest.assets), ["audio.hop", "audio.toy-squeak"]);
    const squeak = first.manifest.assets["audio.toy-squeak"];
    assertEquals(squeak.import, {
      audio: { bus: "sfx", caption: "caption.squeak", maxVoices: 4 },
    });
    assertEquals(squeak.alternates?.map((alternate) => alternate.file), [
      "imported/audio.toy-squeak.wav",
    ]);
    const root = fixture.contentRoot;
    const copied = await Deno.readFile(new URL("imported/audio.toy-squeak.wav", root));
    assertEquals(await sha256(copied), await sha256(ONE_SECOND.wav));
    const created = await Deno.readTextFile(new URL("source/audio/hop.mp3.asset.json", root));
    assert(created.includes('"asset": "audio.hop"'), created);
    assertEquals((first.manifest.assets["audio.hop"].meta as AudioMeta).mime, "audio/mpeg");
    const second = await importProject(fixture.project, OPTIONS);
    assertEquals(second.changed, []);
    assertEquals(second.errors, []);
  } finally {
    await removeFixture(fixture);
  }
});

Deno.test("a Project import: invalid import.audio is TAE7114; two sidecars of one Asset are an error", async () => {
  const sidecar = (asset: string, audio: unknown) =>
    JSON.stringify({ type: "assetSidecar", formatVersion: 1, asset, import: { audio } });
  const fixture = await createFixtureProject({
    "source/bad.wav": ONE_SECOND.wav,
    "source/bad.wav.asset.json": sidecar("audio.bad", { pitchJitter: 3, loopStartBar: 1 }),
    "source/twice.ogg": ONE_SECOND.ogg,
    "source/twice.ogg.asset.json": sidecar("audio.twice", {}),
    "source/twice.asset.json": sidecar("audio.twice", {}),
  });
  try {
    const report = await importProject(fixture.project, OPTIONS);
    const codes = report.errors.map((error) => error.code).sort();
    assertEquals(codes, ["TAE7114", "TAE7201"]);
    const invalid = report.errors.find((error) => error.code === "TAE7114")!;
    assertEquals(invalid.problems.map((problem) => problem.path), [
      "import.audio.pitchJitter",
    ]);
    const twice = report.errors.find((error) => error.code === "TAE7201")!;
    assertEquals(twice.details.file, "source/twice.asset.json");
  } finally {
    await removeFixture(fixture);
  }
});
