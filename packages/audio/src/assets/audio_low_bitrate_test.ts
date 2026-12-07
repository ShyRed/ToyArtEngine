/**
 * The low-bitrate pick of the `audio` loader (AST-18, M18 contract §11, §19.2): on `low` the
 * playable file with the lowest known `bitrateKbps`; other levels keep the preference order;
 * unknown bitrates, unplayable files and a Quality switch between selectFile and load.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { AssetLoadContext, AssetManifestEntry } from "@toyart/assets";
import { getLogger } from "@toyart/core";
import { audioCandidates, createAudioLoader, pickAudioCandidate } from "./audio_loader.ts";

const ENTRY: AssetManifestEntry = {
  type: "audio",
  file: "imported/audio.theme.ogg",
  hash: "sha256-a",
  size: 10,
  deps: [],
  alternates: [
    {
      file: "imported/audio.theme.mp3",
      hash: "sha256-b",
      size: 12,
      mime: "audio/mpeg",
      bitrateKbps: 64,
    },
    {
      file: "imported/audio.theme.wav",
      hash: "sha256-c",
      size: 40,
      mime: "audio/wav",
      bitrateKbps: 768,
    },
  ],
  meta: { mime: "audio/ogg", durationS: 20, sampleRate: 48000, channels: 2, bitrateKbps: 96 },
};

const ALL = () => "probably" as const;

/** A load context for `id`. */
function loadContext(id: string): AssetLoadContext {
  return {
    id,
    acquire: () => {
      throw new Error("the audio loader acquires nothing");
    },
    log: getLogger("audio-test"),
  };
}

Deno.test("low picks the playable file with the lowest bitrate; other levels the preference", () => {
  const loader = createAudioLoader({ canPlayType: ALL });
  assertEquals(loader.selectFile(ENTRY), "imported/audio.theme.ogg");
  loader.setQuality("low");
  assertEquals(loader.selectFile(ENTRY), "imported/audio.theme.mp3");
  loader.setQuality("medium");
  assertEquals(loader.selectFile(ENTRY), "imported/audio.theme.ogg");
  const startsLow = createAudioLoader({ canPlayType: ALL, quality: "low" });
  assertEquals(startsLow.selectFile(ENTRY), "imported/audio.theme.mp3");
});

Deno.test("low never picks an unplayable file, whatever its bitrate", () => {
  const noMp3 = createAudioLoader({
    canPlayType: (mime) => mime === "audio/mpeg" ? "" : "maybe",
    quality: "low",
  });
  assertEquals(noMp3.selectFile(ENTRY), "imported/audio.theme.ogg");
  const wavOnly = createAudioLoader({
    canPlayType: (mime) => mime === "audio/wav" ? "maybe" : "",
    quality: "low",
  });
  assertEquals(wavOnly.selectFile(ENTRY), "imported/audio.theme.wav");
  const none = createAudioLoader({ canPlayType: () => "", quality: "low" });
  assertEquals(none.selectFile(ENTRY), "imported/audio.theme.ogg");
});

Deno.test("unknown bitrates (a v4 manifest) keep the preference order on low", () => {
  const list = audioCandidates({
    ...ENTRY,
    meta: { mime: "audio/ogg", durationS: 20, sampleRate: 48000, channels: 2 },
    alternates: ENTRY.alternates!.map(({ bitrateKbps: _, ...rest }) => rest),
  });
  assertEquals(list.map((candidate) => candidate.bitrateKbps), [undefined, undefined, undefined]);
  assertEquals(pickAudioCandidate(list, () => true, true).file, "imported/audio.theme.ogg");
  // A known bitrate beats an unknown first choice; an unknown one never beats a known one.
  const mixed = audioCandidates({
    ...ENTRY,
    meta: { mime: "audio/ogg", durationS: 20, sampleRate: 48000, channels: 2 },
  });
  assertEquals(pickAudioCandidate(mixed, () => true, true).file, "imported/audio.theme.mp3");
});

Deno.test("load reports the MIME type of the file selectFile chose, across a Quality switch", async () => {
  const loader = createAudioLoader({ canPlayType: ALL, quality: "low" });
  assertEquals(loader.selectFile(ENTRY), "imported/audio.theme.mp3");
  loader.setQuality("high");
  const { value } = await loader.load(ENTRY, new ArrayBuffer(2), loadContext("audio.theme"));
  assertEquals(value.mime, "audio/mpeg");
});
