/**
 * MIDI scores (M15 contract §9.2): byte scores are named after their content, and an Asset that
 * loads as something other than a midi Asset logs TAE9813.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { MusicScore } from "@toyart/procgen";
import { memoryClips } from "../runtime/runtime_test_support.ts";
import { type MidiParsers, MidiScores } from "./midi_scores.ts";
import { captureLogger, notesScore } from "./music_test_support.ts";

const PARSERS: MidiParsers = {
  parseMidi: () => ({ format: 0, ticksPerBeat: 480, tracks: [] }) as never,
  midiToScore: (_song, options): MusicScore => ({ ...notesScore(), name: options?.name ?? "midi" }),
};

Deno.test("byte scores are named after their bytes", () => {
  const scores = new MidiScores(null, captureLogger(), PARSERS);
  const first = scores.fromBytes(new Uint8Array([1, 2, 3]))!;
  const again = scores.fromBytes(new Uint8Array([1, 2, 3]))!;
  const other = scores.fromBytes(new Uint8Array([1, 2, 4]))!;
  assert(first.name.startsWith("midi:"));
  assertEquals(first.name, again.name, "the same file keeps its name");
  assert(first.name !== other.name, "a different file is a different score");
  assertEquals(scores.fromBytes(new Uint8Array([1]), { name: "tune" })!.name, "tune");
});

Deno.test("an Asset that is not a midi Asset logs TAE9813", async () => {
  const log = captureLogger();
  const scores = new MidiScores(memoryClips({ "midi.not-midi": {} }), log, PARSERS);
  assertEquals(await scores.fromAsset("midi.not-midi"), null);
  assertEquals(log.messages.length, 1);
  assert(log.messages[0].includes("TAE9813"), log.messages[0]);
});
