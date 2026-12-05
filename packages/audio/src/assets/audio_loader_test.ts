/**
 * The `audio` loader (M14 contract §4.4): `selectFile` by `canPlayType`, the clip it builds and
 * the dispose notification.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { AudioClip } from "./audio_clip.ts";
import { createAudioLoader, onClipDisposed } from "./audio_loader.ts";

const ENTRY = {
  type: "audio",
  file: "imported/audio.garden-music.ogg",
  hash: "sha256-a",
  size: 10,
  deps: [],
  alternates: [
    { file: "imported/audio.garden-music.mp3", hash: "sha256-b", size: 12, mime: "audio/mpeg" },
    { file: "imported/audio.garden-music.wav", hash: "sha256-c", size: 40, mime: "audio/wav" },
  ],
  meta: { mime: "audio/ogg", durationS: 20, sampleRate: 24000, channels: 1 },
  import: { audio: { bus: "music", loop: true, bpm: 96 } },
};

Deno.test("selectFile picks the first playable encoding, else file", () => {
  const all = createAudioLoader({ canPlayType: () => "probably" });
  assertEquals(all.selectFile(ENTRY), "imported/audio.garden-music.ogg");
  const noOgg = createAudioLoader({
    canPlayType: (mime) => mime === "audio/ogg" ? "" : "maybe",
  });
  assertEquals(noOgg.selectFile(ENTRY), "imported/audio.garden-music.mp3");
  const wavOnly = createAudioLoader({
    canPlayType: (mime) => mime === "audio/wav" ? "maybe" : "",
  });
  assertEquals(wavOnly.selectFile(ENTRY), "imported/audio.garden-music.wav");
  const none = createAudioLoader({ canPlayType: () => "" });
  assertEquals(none.selectFile(ENTRY), "imported/audio.garden-music.ogg");
});

Deno.test("headless (no DOM) selects file", () => {
  assertEquals(createAudioLoader().selectFile(ENTRY), "imported/audio.garden-music.ogg");
});

Deno.test("load keeps the encoded bytes, metadata and import settings", async () => {
  const loader = createAudioLoader({ canPlayType: (mime) => mime === "audio/mpeg" ? "maybe" : "" });
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  const result = await loader.load(ENTRY, bytes, { id: "audio.garden-music" });
  assertEquals(result.gpuBytes, 0);
  assertEquals(result.value.id, "audio.garden-music");
  assertEquals(result.value.bytes, bytes);
  assertEquals(result.value.mime, "audio/mpeg");
  assertEquals(result.value.meta?.durationS, 20);
  assertEquals(result.value.settings, { bus: "music", loop: true, bpm: 96 });
  assertEquals(loader.type, "audio");
});

Deno.test("an entry without audio fields loads with defaults", async () => {
  const loader = createAudioLoader({ canPlayType: () => "maybe" });
  const result = await loader.load({ file: "imported/audio.pop.wav" }, new ArrayBuffer(4), {
    id: "audio.pop",
  });
  assertEquals(result.value.mime, "audio/wav");
  assertEquals(result.value.meta, null);
  assertEquals(result.value.settings, {});
});

Deno.test("dispose notifies the decode caches", async () => {
  const loader = createAudioLoader({ canPlayType: () => "" });
  const disposed: AudioClip[] = [];
  const unsubscribe = onClipDisposed((clip) => disposed.push(clip));
  const { value } = await loader.load(ENTRY, new ArrayBuffer(1), { id: "audio.garden-music" });
  loader.dispose(value);
  unsubscribe();
  loader.dispose(value);
  assertEquals(disposed, [value]);
});
