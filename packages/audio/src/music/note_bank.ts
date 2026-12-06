/**
 * The note bank (AUD-09, PROC-14, M15 contract §6.3, ADR 0097): renders each pitched Toy
 * Instrument once per Pitch Zone (every `NOTE_ZONE_SEMITONES` from its range low) and each drum
 * piece once, at `NOTE_SAMPLE_RATE` through the M14 SFX render path, and caches the buffers. A note
 * plays the nearest zone's buffer with a `playbackRate` of at most ±1.5 semitones.
 *
 * @module
 */

import { deriveSeed, type Logger } from "@toyart/core";
import type {
  DrumPiece,
  MusicScore,
  SfxPreset,
  SfxVariation,
  ToyInstrument,
} from "@toyart/procgen";
import {
  MUSIC_BANK_MAX_BUFFERS,
  NOTE_SAMPLE_RATE,
  NOTE_ZONE_SEMITONES,
} from "../audio_constants.ts";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";

/** How far a zone may sit from the instrument's base note, semitones (`pitchScale` 0.25..4). */
const MAX_ZONE_OFFSET = 24;

/** Renders an SFX Preset to a buffer (the M14 `SfxRenderer` fits). */
export interface NoteRenderer {
  render(
    preset: SfxPreset,
    seed: number,
    variation: SfxVariation | undefined,
    sampleRate: number,
  ): Promise<AudioBuffer>;
  /** Renders at most one queued fallback job (called once per Frame). */
  pump(): void;
  dispose(): void;
}

/** What the bank needs besides the renderer. */
export interface NoteBankDeps {
  readonly renderer: NoteRenderer;
  readonly log: Logger;
  /** The Toy Instrument of a name (Game instruments, then `TOY_INSTRUMENTS`), else null. */
  instrument(name: string): ToyInstrument | null;
  /** General MIDI percussion key → drum piece (`gmDrumPiece`). */
  drumPiece(key: number): DrumPiece;
}

/** How a note sounds; the bank fills one reused record per note. */
export interface NoteVoice {
  buffer: AudioBuffer | null;
  playbackRate: number;
  instrument: ToyInstrument | null;
}

/**
 * What {@link NoteBank.voice} found: `ready`, `notReady` (known instrument, buffer not rendered
 * yet) or `unknown` (no Toy Instrument of that name; TAE9810, logged once).
 */
export type NoteLookup = "ready" | "notReady" | "unknown";

/** Folds a note by octaves into `[low, high]` (clamped when the range is narrower than an octave). */
export function foldNote(note: number, low: number, high: number): number {
  let folded = note;
  while (folded < low) folded += 12;
  while (folded > high) folded -= 12;
  return folded < low ? low : folded;
}

/** The Pitch Zone (a MIDI note) nearest to `note`, kept within `baseNote ± 24`. */
export function pitchZone(note: number, low: number, baseNote: number): number {
  const zone = low + Math.round((note - low) / NOTE_ZONE_SEMITONES) * NOTE_ZONE_SEMITONES;
  const min = baseNote - MAX_ZONE_OFFSET;
  const max = baseNote + MAX_ZONE_OFFSET;
  return zone < min ? min : zone > max ? max : zone;
}

/** One cached buffer. */
interface BankBuffer {
  buffer: AudioBuffer | null;
  pending: Promise<void> | null;
  /** The score generation that used it last. */
  tag: number;
  /** Monotonic use counter for the least-recently-used eviction. */
  used: number;
}

/** The buffers of one instrument definition. */
interface InstrumentEntry {
  readonly instrument: ToyInstrument;
  /** Pitch Zone note (pitched) or drum piece name → buffer. */
  readonly buffers: Map<number | DrumPiece, BankBuffer>;
}

/** Renders and caches Pitch Zones and drum pieces. */
export class NoteBank {
  readonly #deps: NoteBankDeps;
  readonly #entries = new Map<string, InstrumentEntry>();
  readonly #warned = new Set<string>();
  readonly #pieces: (DrumPiece | undefined)[] = [];
  #current = -1;
  #previous = -1;
  #used = 0;
  #count = 0;

  constructor(deps: NoteBankDeps) {
    this.#deps = deps;
  }

  /** Rendered buffers held. */
  get count(): number {
    return this.#count;
  }

  /** Marks the current and the previous score generation; their buffers are never evicted. */
  retain(current: number, previous: number): void {
    this.#current = current;
    this.#previous = previous;
  }

  /** Fills `out` with how `note` of `instrumentName` sounds; see {@link NoteLookup}. */
  voice(instrumentName: string, note: number, out: NoteVoice): NoteLookup {
    const entry = this.#entry(instrumentName);
    out.buffer = null;
    out.playbackRate = 1;
    out.instrument = entry?.instrument ?? null;
    if (entry === null) return "unknown";
    const instrument = entry.instrument;
    let key: number | DrumPiece;
    if (instrument.kind === "drums") key = this.#pieceOf(note);
    else {
      const folded = foldNote(note, instrument.range[0], instrument.range[1]);
      key = pitchZone(folded, instrument.range[0], instrument.baseNote);
      out.playbackRate = Math.pow(2, (folded - key) / 12);
    }
    const cached = entry.buffers.get(key);
    if (cached === undefined || cached.buffer === null) return "notReady";
    cached.used = ++this.#used;
    out.buffer = cached.buffer;
    return "ready";
  }

  /**
   * Renders every zone and piece the score's notes need (after octave folding) and tags them with
   * `tag` (the score generation); resolves when all are ready. Unknown instruments log TAE9810
   * once; failed renders are logged and leave their notes missing.
   */
  prepare(score: MusicScore, tag: number): Promise<void> {
    const waits: Promise<void>[] = [];
    for (const section of score.sections) {
      for (const notes of Object.values(section.notes ?? {})) {
        for (const note of notes) {
          const wait = this.#need(note.instrument, note.note, tag);
          if (wait !== null) waits.push(wait);
        }
      }
    }
    this.#evict();
    return Promise.all(waits).then(() => {});
  }

  /** Forgets every buffer. */
  dispose(): void {
    this.#entries.clear();
    this.#count = 0;
  }

  /** Makes sure one note's buffer exists or renders; returns its pending render, if any. */
  #need(instrumentName: string, note: number, tag: number): Promise<void> | null {
    const entry = this.#entry(instrumentName);
    if (entry === null) return null;
    const instrument = entry.instrument;
    let key: number | DrumPiece;
    let preset: SfxPreset;
    let variation: SfxVariation | undefined;
    if (instrument.kind === "drums") {
      key = this.#pieceOf(note);
      preset = instrument.pieces[key];
    } else {
      const folded = foldNote(note, instrument.range[0], instrument.range[1]);
      key = pitchZone(folded, instrument.range[0], instrument.baseNote);
      preset = instrument.preset;
      variation = { pitchScale: Math.pow(2, (key - instrument.baseNote) / 12) };
    }
    let cached = entry.buffers.get(key);
    if (cached === undefined) {
      const created: BankBuffer = { buffer: null, pending: null, tag, used: ++this.#used };
      cached = created;
      entry.buffers.set(key, created);
      const seed = deriveSeed(0, "note", instrument.name, key);
      created.pending = this.#deps.renderer.render(preset, seed, variation, NOTE_SAMPLE_RATE).then(
        (buffer) => {
          created.pending = null;
          if (entry.buffers.get(key) !== created) return;
          created.buffer = buffer;
          this.#count++;
        },
        (error: unknown) => {
          created.pending = null;
          if (entry.buffers.get(key) === created) entry.buffers.delete(key);
          this.#deps.log.warn(
            `Toy Instrument "${instrument.name}" could not render ${key}: ${error}`,
          );
        },
      );
    }
    cached.tag = tag;
    cached.used = ++this.#used;
    return cached.pending;
  }

  /** The cache entry of an instrument; a redefined instrument starts a fresh entry. */
  #entry(name: string): InstrumentEntry | null {
    const instrument = this.#deps.instrument(name);
    if (instrument === null) {
      if (!this.#warned.has(name)) {
        this.#warned.add(name);
        this.#deps.log.warn(
          audioRuntimeErrors.unknownMusic({ kind: "Toy Instrument", name, candidates: [] }),
        );
      }
      return null;
    }
    const entry = this.#entries.get(name);
    if (entry !== undefined && entry.instrument === instrument) return entry;
    if (entry !== undefined) this.#drop(entry);
    const fresh: InstrumentEntry = { instrument, buffers: new Map() };
    this.#entries.set(name, fresh);
    return fresh;
  }

  /** The drum piece of a General MIDI key (cached per key). */
  #pieceOf(key: number): DrumPiece {
    const index = key | 0;
    let piece = this.#pieces[index];
    if (piece === undefined) {
      piece = this.#deps.drumPiece(index);
      this.#pieces[index] = piece;
    }
    return piece;
  }

  #drop(entry: InstrumentEntry): void {
    for (const cached of entry.buffers.values()) if (cached.buffer !== null) this.#count--;
    entry.buffers.clear();
  }

  /** Evicts least-recently-used buffers of other scores while the bank holds too many. */
  #evict(): void {
    if (this.#count <= MUSIC_BANK_MAX_BUFFERS) return;
    const candidates: { entry: InstrumentEntry; key: number | DrumPiece; used: number }[] = [];
    for (const entry of this.#entries.values()) {
      for (const [key, cached] of entry.buffers) {
        if (cached.buffer === null || cached.tag === this.#current) continue;
        if (cached.tag === this.#previous) continue;
        candidates.push({ entry, key, used: cached.used });
      }
    }
    candidates.sort((a, b) => a.used - b.used);
    for (const candidate of candidates) {
      if (this.#count <= MUSIC_BANK_MAX_BUFFERS) break;
      candidate.entry.buffers.delete(candidate.key);
      this.#count--;
    }
  }
}
