/**
 * The MIDI import (AST-06, M15 §8.1): a `.mid` or `.midi` source is one `midi` Asset, copied byte
 * for byte to `imported/<asset-id>.<ext>`. The importer only checks the header (`MThd` of length 6,
 * format 0 or 1, a ticks-per-quarter-note division, at least one complete `MTrk` chunk) and fails
 * with TAE7115 otherwise; the full parse happens at runtime (`parseMidi`, TAE9811). Sidecars of
 * `midi` sources hold the Asset ID and aliases only (no import settings).
 *
 * @module
 */

import type { AssetManifestEntry } from "@toyart/assets";
import type { ToyArtError } from "@toyart/core";
import { audioImportErrors } from "../../packages/assets/src/audio_import_errors.ts";
import { IMPORTED_DIR, sha256 } from "./content_files.ts";

/** Largest MIDI file the runtime parses (1 MiB, M15 §8.3); larger files fail at import already. */
export const MIDI_MAX_BYTES = 1024 * 1024;

/** Length of a chunk header: four ASCII id bytes and a 32-bit big-endian length. */
const CHUNK_HEADER_BYTES = 8;
/** The `MThd` body length of every Standard MIDI File. */
const HEADER_BODY_BYTES = 6;
/** Top bit of the division word: set for SMPTE timing, clear for ticks per quarter note. */
const SMPTE_DIVISION_BIT = 0x8000;

/** What the header says about a Standard MIDI File. */
export interface MidiHeaderInfo {
  /** 0: one track; 1: simultaneous tracks. */
  readonly format: 0 | 1;
  /** Track count from `MThd`. */
  readonly tracks: number;
  /** Ticks per quarter note. */
  readonly ppq: number;
  /** Complete `MTrk` chunks found in the file. */
  readonly trackChunks: number;
}

/** A header the importer cannot accept; `message` is the reason TAE7115 reports. */
export class MidiHeaderError extends Error {
  /** @param reason Why the file is not accepted, in plain words ("format 2 is not supported"). */
  constructor(reason: string) {
    super(reason);
    this.name = "MidiHeaderError";
  }
}

/** The four ASCII bytes at `offset` as a string. */
function chunkId(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

/**
 * Checks a Standard MIDI File header and walks its chunks (MidiHeaderError with the reason
 * otherwise). Unknown chunk types are skipped, as the SMF specification asks.
 */
export function readMidiHeader(bytes: Uint8Array): MidiHeaderInfo {
  if (bytes.length > MIDI_MAX_BYTES) {
    throw new MidiHeaderError(`${bytes.length} bytes is over the limit of ${MIDI_MAX_BYTES}`);
  }
  if (bytes.length < CHUNK_HEADER_BYTES + HEADER_BODY_BYTES || chunkId(bytes, 0) !== "MThd") {
    throw new MidiHeaderError('it does not start with an "MThd" header chunk');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLength = view.getUint32(4);
  if (headerLength !== HEADER_BODY_BYTES) {
    throw new MidiHeaderError(`the header chunk is ${headerLength} bytes long, not 6`);
  }
  const format = view.getUint16(8);
  const tracks = view.getUint16(10);
  const division = view.getUint16(12);
  if (format !== 0 && format !== 1) {
    throw new MidiHeaderError(`format ${format} is not supported (only 0 and 1)`);
  }
  if ((division & SMPTE_DIVISION_BIT) !== 0) {
    throw new MidiHeaderError("SMPTE time division is not supported (use ticks per quarter note)");
  }
  if (division === 0) throw new MidiHeaderError("the division is 0 ticks per quarter note");
  if (tracks === 0) throw new MidiHeaderError("the header declares no tracks");
  let trackChunks = 0;
  let offset = CHUNK_HEADER_BYTES + HEADER_BODY_BYTES;
  while (offset < bytes.length) {
    if (offset + CHUNK_HEADER_BYTES > bytes.length) {
      throw new MidiHeaderError(`a chunk header is truncated at byte ${offset}`);
    }
    const id = chunkId(bytes, offset);
    const length = view.getUint32(offset + 4);
    const end = offset + CHUNK_HEADER_BYTES + length;
    if (end > bytes.length) {
      throw new MidiHeaderError(`the "${id}" chunk at byte ${offset} is truncated`);
    }
    if (id === "MTrk") trackChunks++;
    offset = end;
  }
  if (trackChunks === 0) throw new MidiHeaderError('it has no "MTrk" track chunk');
  return { format, tracks, ppq: division, trackChunks };
}

/** The lower-case MIDI extension of `file` (".mid" or ".midi"), or "" for other files. */
export function midiExtensionOf(file: string): string {
  const name = file.toLowerCase();
  if (name.endsWith(".midi")) return ".midi";
  return name.endsWith(".mid") ? ".mid" : "";
}

/** What {@link importMidi} needs. */
export interface MidiImportInput {
  /** The Asset ID from the sidecar ("midi.shop-tune"). */
  readonly id: string;
  /** Content-relative source path ("source/midi/shop-tune.mid"). */
  readonly file: string;
  readonly bytes: Uint8Array;
}

/** What {@link importMidi} produces: the entry and the copy to write, or the error. */
export interface MidiImportResult {
  readonly entry: AssetManifestEntry | null;
  readonly writes: readonly { readonly file: string; readonly bytes: Uint8Array }[];
  readonly errors: readonly ToyArtError[];
}

/** Imports one MIDI Asset: header check (TAE7115), copy, hash. */
export async function importMidi(input: MidiImportInput): Promise<MidiImportResult> {
  try {
    readMidiHeader(input.bytes);
  } catch (error) {
    if (!(error instanceof MidiHeaderError)) throw error;
    const unreadable = audioImportErrors.unreadableMidiFile({
      file: input.file,
      reason: error.message,
    });
    return { entry: null, writes: [], errors: [unreadable] };
  }
  const file = `${IMPORTED_DIR}/${input.id}${midiExtensionOf(input.file)}`;
  const hash = await sha256(input.bytes);
  const entry: AssetManifestEntry = {
    type: "midi",
    file,
    hash,
    size: input.bytes.length,
    deps: [],
    source: { file: input.file, hash },
  };
  return { entry, writes: [{ file, bytes: input.bytes }], errors: [] };
}
