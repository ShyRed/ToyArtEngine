/**
 * The lazy half of `__toyart.audio.music` (M15 contract §11.3): the beat log start needs a running
 * runtime, and `waitForMusicStart` resolves once the named score plays.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import type { AudioResource } from "@toyart/audio";
import { startMusicBeatLog, waitForMusicStart } from "./automation_music_start.ts";

/** An `audio` Resource with only what these functions read. */
function fakeAudio(music: { running: boolean; score: string | null; playing: boolean }) {
  return {
    runtime: null,
    state: "running",
    music: {
      get score() {
        return music.score;
      },
      get playing() {
        return music.playing;
      },
      clock: {
        get running() {
          return music.running;
        },
        onBeat: () => () => {},
      },
    },
  } as unknown as AudioResource;
}

Deno.test("the beat log cannot start before the audio runtime runs", () => {
  const audio = fakeAudio({ running: false, score: null, playing: false });
  assertThrows(() => startMusicBeatLog(audio), Error, "not running yet");
});

Deno.test("waitForMusicStart resolves once the named score plays", async () => {
  const music = { running: false, score: null as string | null, playing: false };
  const audio = fakeAudio(music);
  let resolved = false;
  const wait = waitForMusicStart(audio, "garden", () => Number.NaN).then(() => resolved = true);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assertEquals(resolved, false);
  Object.assign(music, { running: true, score: "garden", playing: true });
  await wait;
  assertEquals(resolved, true);
});
