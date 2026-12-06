/**
 * Test support for the music runtime: Toy Instruments built from simple SFX Presets, a note
 * renderer that returns silent buffers at once and records what it rendered, a captured logger
 * and small scores with notes and with stems. Not exported by the package.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import type {
  DrumPiece,
  DrumToyInstrument,
  MusicLayerSpec,
  MusicNote,
  MusicScore,
  MusicSong,
  MusicStyle,
  PitchedToyInstrument,
  SfxPreset,
  SfxVariation,
  SongOverrides,
  ToyInstrument,
} from "@toyart/procgen";
import type { ProcgenMusicModule } from "./music_library.ts";
import type { NoteRenderer } from "./note_bank.ts";
import { testPreset } from "../runtime/runtime_test_support.ts";

/** A pitched test instrument (C4 base, range 48–72, ring-out unless `sustain`). */
export function testInstrument(
  name: string,
  extra: Partial<PitchedToyInstrument> = {},
): PitchedToyInstrument {
  return {
    kind: "pitched",
    name,
    doc: "Test instrument.",
    preset: testPreset(`${name}-tone`),
    baseNote: 60,
    range: [48, 72],
    sustain: false,
    ...extra,
  };
}

const PIECES: readonly DrumPiece[] = [
  "kick",
  "snare",
  "shaker",
  "tomLow",
  "tomHigh",
  "woodblock",
  "clap",
  "triangle",
];

/** A test drum kit. */
export function testDrums(name = "drums"): DrumToyInstrument {
  const pieces = Object.fromEntries(PIECES.map((piece) => [piece, testPreset(`${name}-${piece}`)]));
  return {
    kind: "drums",
    name,
    doc: "Test drums.",
    pieces: pieces as Record<DrumPiece, SfxPreset>,
  };
}

/** A drum mapping for tests: 36 kick, 38 snare, anything else shaker. */
export function testDrumPiece(key: number): DrumPiece {
  return key === 36 ? "kick" : key === 38 ? "snare" : "shaker";
}

/** One recorded render. */
export interface RenderRecord {
  readonly preset: string;
  readonly seed: number;
  readonly pitchScale: number;
  readonly sampleRate: number;
}

/** A renderer that resolves silent buffers of `seconds` at once and records each render. */
export function recordingRenderer(
  context: { createBuffer(channels: number, length: number, rate: number): unknown },
  seconds = 1,
): NoteRenderer & { readonly renders: RenderRecord[]; pumps: number } {
  const renders: RenderRecord[] = [];
  return {
    renders,
    pumps: 0,
    render(preset: SfxPreset, seed: number, variation: SfxVariation | undefined, rate: number) {
      renders.push({
        preset: preset.name,
        seed,
        pitchScale: variation?.pitchScale ?? 1,
        sampleRate: rate,
      });
      return Promise.resolve(
        context.createBuffer(1, Math.round(seconds * rate), rate) as AudioBuffer,
      );
    },
    pump() {
      this.pumps++;
    },
    dispose() {},
  };
}

/** A logger that records warnings and errors as text. */
export function captureLogger(): Logger & { readonly messages: string[] } {
  const messages: string[] = [];
  const record = (message: unknown) => messages.push(String(message));
  return {
    category: "audio",
    messages,
    debug: () => {},
    info: () => {},
    warn: record,
    error: record,
    enabled: () => true,
  };
}

/** Instruments by name for lookups. */
export function instrumentTable(
  instruments: readonly ToyInstrument[],
): (name: string) => ToyInstrument | null {
  const byName = new Map(instruments.map((instrument) => [instrument.name, instrument]));
  return (name) => byName.get(name) ?? null;
}

/** The test score's layers: base (0), melody (0.4), sparkle (0.8). */
export const TEST_LAYERS: readonly MusicLayerSpec[] = [
  { name: "base", threshold: 0 },
  { name: "melody", threshold: 0.4 },
  { name: "sparkle", threshold: 0.8 },
];

/** Quarter notes of `instrument` on every beat of `bars` 4/4 bars. */
export function quarterNotes(instrument: string, bars: number, note = 60): MusicNote[] {
  return Array.from({ length: bars * 4 }, (_, beat) => ({
    beat,
    length: 1,
    note,
    velocity: 1,
    instrument,
  }));
}

/**
 * A notes score at 120 BPM (2 s bars) of instrument `piano`: sections A (2 bars, loops) and B (1
 * bar, back to A; notes a semitone higher).
 */
export function notesScore(name = "notes"): MusicScore {
  // Section B plays every note a semitone higher, so tests can tell the sections apart.
  const layerNotes = (bars: number, shift = 0) => ({
    base: quarterNotes("piano", bars, 48 + shift),
    melody: quarterNotes("piano", bars, 64 + shift),
    sparkle: quarterNotes("piano", bars, 71 + shift),
  });
  return {
    name,
    bpm: 120,
    beatsPerBar: 4,
    layers: TEST_LAYERS,
    sections: [
      { name: "A", bars: 2, notes: layerNotes(2) },
      { name: "B", bars: 1, next: "A", notes: layerNotes(1, 1) },
    ],
  };
}

/** The same structure as {@link notesScore} with a stem per layer and section. */
export function stemsScore(name = "stems"): MusicScore {
  const stems = (section: string) => ({
    base: `audio.${section}-base`,
    melody: `audio.${section}-melody`,
    sparkle: `audio.${section}-sparkle`,
  });
  return {
    name,
    bpm: 120,
    beatsPerBar: 4,
    layers: TEST_LAYERS,
    sections: [
      { name: "A", bars: 2, stems: stems("a") },
      { name: "B", bars: 1, next: "A", stems: stems("b") },
    ],
  };
}

/** A Music Style for tests (only its name matters to the fake generator). */
export function testStyle(name = "test-style"): MusicStyle {
  return { name, doc: "Test style.", bpm: [120, 120], beatsPerBar: 4 } as unknown as MusicStyle;
}

/** One `generateSong` call of {@link fakeProcgenMusic}. */
export interface SongCall {
  readonly style: string;
  readonly seed: number;
  readonly overrides: SongOverrides | undefined;
}

/**
 * A stand-in for `@toyart/procgen/music`: the instrument `piano`, the given styles, and a
 * `generateSong` that returns {@link notesScore} as a song named `song-<seed>` (bpm, key and scale
 * from the overrides) and records each call. Validators pass values through.
 */
export function fakeProcgenMusic(
  styles: readonly MusicStyle[] = [testStyle()],
): ProcgenMusicModule & { readonly songs: SongCall[] } {
  const songs: SongCall[] = [];
  return {
    songs,
    generateSong(style: MusicStyle, seed: number, overrides?: SongOverrides): MusicSong {
      songs.push({ style: style.name, seed, overrides });
      return {
        ...notesScore(`song-${seed}`),
        bpm: overrides?.bpm ?? 120,
        style: style.name,
        seed,
        key: overrides?.key ?? "C",
        scale: overrides?.scale ?? "major",
        chords: {},
        motif: [],
      };
    },
    musicAreaSeed: (worldSeed: number, area: string) => worldSeed * 31 + area.length,
    validateMusicStyle: (value: unknown) => value as MusicStyle,
    validateToyInstrument: (value: unknown) => value as ToyInstrument,
    validateMusicScore: (value: unknown) => value as MusicScore,
    SHIPPED_MUSIC_STYLES: Object.fromEntries(styles.map((style) => [style.name, style])),
    TOY_INSTRUMENTS: { piano: testInstrument("piano") },
    gmDrumPiece: testDrumPiece,
  };
}
