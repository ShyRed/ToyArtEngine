/**
 * The audio header readers (M14 §4.3, §19.2): WAV PCM 16/24-bit and float 32, OGG Vorbis and Opus
 * (duration from the last granule of the first stream), MP3 CBR with and without Xing (ID3v2
 * skipped), and the reasons of unreadable files.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { mp3File, oggFile, wavFile } from "./audio_fixtures.ts";
import { AudioHeaderError, readAudioHeader } from "./audio_headers.ts";
import { id3v2Length, mp3FrameAt } from "./mp3_header.ts";

/** The reason a read fails with. */
function reason(bytes: Uint8Array, extension: string): string {
  return assertThrows(() => readAudioHeader(bytes, extension), AudioHeaderError).message;
}

Deno.test("WAV: PCM 16 and 24-bit and float 32, mono and stereo, odd chunks skipped", () => {
  assertEquals(readAudioHeader(wavFile(), ".wav"), {
    mime: "audio/wav",
    sampleRate: 48_000,
    channels: 1,
    durationS: 0.1,
  });
  const stereo24 = readAudioHeader(
    wavFile({ bits: 24, channels: 2, sampleRate: 44_100, frames: 44_100 }),
    ".WAV",
  );
  assertEquals([stereo24.channels, stereo24.sampleRate, stereo24.durationS], [2, 44_100, 1]);
  assertEquals(readAudioHeader(wavFile({ bits: 32, frames: 24_000 }), ".wav").durationS, 0.5);
  assertEquals(readAudioHeader(wavFile({ channels: 6 }), ".wav").channels, 6);
});

Deno.test("WAV: unsupported encodings and broken files name the reason", () => {
  assertEquals(reason(new Uint8Array(12), ".wav"), "no RIFF/WAVE header");
  const adpcm = reason(wavFile({ formatTag: 2 }), ".wav");
  assertEquals(adpcm.startsWith("unsupported WAV encoding (format 2, 16-bit"), true, adpcm);
  const pcm8 = wavFile({ frames: 10 });
  new DataView(pcm8.buffer).setUint16(34, 8, true);
  assertEquals(reason(pcm8, ".wav").includes("8-bit"), true);
  assertEquals(reason(wavFile().subarray(0, 36), ".wav"), "no data chunk");
});

Deno.test("OGG: Vorbis rate and channels; duration from the first stream's last granule", () => {
  const vorbis = readAudioHeader(oggFile({ sampleRate: 44_100, lastGranule: 88_200n }), ".ogg");
  assertEquals(vorbis, { mime: "audio/ogg", sampleRate: 44_100, channels: 2, durationS: 2 });
});

Deno.test("OGG: Opus decodes at 48 kHz; the pre-skip is not part of the duration", () => {
  const opus = readAudioHeader(
    oggFile({ codec: "opus", channels: 1, sampleRate: 44_100, preSkip: 312, lastGranule: 48_312n }),
    ".ogg",
  );
  assertEquals(opus, { mime: "audio/ogg", sampleRate: 48_000, channels: 1, durationS: 1 });
});

Deno.test("OGG: other codecs and missing capture patterns are unreadable", () => {
  assertEquals(
    reason(oggFile({ codec: "flac" }), ".ogg"),
    "the OGG stream is neither Vorbis nor Opus",
  );
  assertEquals(reason(new Uint8Array(64), ".ogg"), "no OggS capture pattern");
});

Deno.test("MP3: CBR estimate after an ID3v2 tag; frame header fields", () => {
  const bytes = mp3File({ id3Bytes: 200, frames: 100 });
  assertEquals(id3v2Length(bytes), 210);
  const frame = mp3FrameAt(bytes, 210)!;
  assertEquals([frame.mpeg1, frame.bitrate, frame.sampleRate, frame.frameLength], [
    true,
    128,
    44_100,
    417,
  ]);
  const header = readAudioHeader(bytes, ".mp3");
  assertEquals([header.mime, header.sampleRate, header.channels], ["audio/mpeg", 44_100, 2]);
  assertAlmostEquals(header.durationS, 100 * 1152 / 44_100, 0.01);
});

Deno.test("MP3: a Xing frame gives the exact frame count; mono from the channel mode", () => {
  const header = readAudioHeader(
    mp3File({ xingFrames: 1000, frames: 5, mono: true, sampleRate: 48_000, bitrate: 64 }),
    ".mp3",
  );
  assertEquals([header.channels, header.sampleRate], [1, 48_000]);
  assertEquals(header.durationS, 1000 * 1152 / 48_000);
});

Deno.test("MP3: no Layer III frame and unknown extensions are unreadable", () => {
  assertEquals(reason(new Uint8Array(500), ".mp3"), "no MPEG audio Layer III frame");
  assertEquals(reason(wavFile(), ".flac").includes("not an audio extension"), true);
});
