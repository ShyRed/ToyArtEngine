/**
 * Test support: a conductor on the fake context with a `piano` note bank, recording scheduled
 * notes, layer and section changes and the stem buffers it asked for. Not exported by the package.
 *
 * @module
 */

import type { ToyInstrument } from "@toyart/procgen";
import { MUSIC_NOTE_SLOTS } from "../audio_constants.ts";
import { createFakeAudioContext, type FakeGainNode } from "../../testing.ts";
import { Conductor, type MusicControls } from "./conductor.ts";
import { type MusicChangeRecord, MusicCounters, type MusicNoteRecord } from "./music_stats.ts";
import {
  captureLogger,
  instrumentTable,
  recordingRenderer,
  testDrumPiece,
  testInstrument,
} from "./music_test_support.ts";
import { NoteBank } from "./note_bank.ts";
import { NoteSlots } from "./note_slots.ts";
import type { ScoreRun } from "./score_run.ts";

/** Builds the harness; `instruments` default to one `piano`. */
export function conductorHarness(
  instruments: readonly ToyInstrument[] = [testInstrument("piano")],
) {
  const context = createFakeAudioContext();
  const renderer = recordingRenderer(context);
  const log = captureLogger();
  const bank = new NoteBank({
    renderer,
    log,
    instrument: instrumentTable(instruments),
    drumPiece: testDrumPiece,
  });
  const slots = new NoteSlots(context.asContext(), MUSIC_NOTE_SLOTS);
  const controls: MusicControls = { intensity: 0, overrides: new Map() };
  const counters = new MusicCounters();
  const notes: MusicNoteRecord[] = [];
  const changes: MusicChangeRecord[] = [];
  const stems = new Map<string, AudioBuffer>();
  const output = context.createGain() as unknown as AudioNode;
  const conductor = new Conductor({
    context: context.asContext(),
    output,
    voice: (instrument, note, out) => bank.voice(instrument, note, out),
    slots,
    controls,
    counters,
    stemBuffer: (id, sectionS) => {
      let buffer = stems.get(id);
      if (buffer === undefined) {
        const length = Math.round(sectionS * context.sampleRate);
        buffer = context.createBuffer(1, length, context.sampleRate) as unknown as AudioBuffer;
        stems.set(id, buffer);
      }
      return buffer;
    },
    onNote: (record) => notes.push({ ...record }),
    onChange: (record) => changes.push({ ...record }),
  });
  return {
    context,
    renderer,
    log,
    bank,
    slots,
    controls,
    counters,
    notes,
    changes,
    stems,
    conductor,
    /** Moves the clock to `untilS` in `stepS` steps, calling `onStep` and then one pass per step. */
    runUntil(untilS: number, stepS = 0.025, onStep?: (timeS: number) => void): void {
      while (context.currentTime + stepS <= untilS + 1e-9) {
        context.setTime(Math.round((context.currentTime + stepS) * 1e6) / 1e6);
        onStep?.(context.currentTime);
        conductor.pass();
      }
    },
  };
}

/** The automation events of each layer gain of a run, as plain data. */
export function layerTimelines(run: ScoreRun): unknown[][] {
  return run.layers.map((layer) =>
    (layer.node as unknown as FakeGainNode).gain.timeline.events.map((event) => ({ ...event }))
  );
}
