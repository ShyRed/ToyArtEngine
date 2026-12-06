/**
 * `validateToyInstrument` (TAE7961, M15 contract §6.1): checks a pitched Toy Instrument (an SFX
 * Preset with a base note and range) or a drum kit (one preset per piece) and throws one error
 * naming the first bad path with every problem attached; preset problems keep their TAE7950 paths
 * under the instrument's (`preset.layers[0].pitch`).
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { ToyArtError } from "../../../core/src/errors/toyart_error.ts";
import { checkEnum, checkKeys, checkNumber, join, ProblemList } from "../sfx/sfx_checks.ts";
import { validateSfxPreset } from "../sfx/sfx_preset.ts";
import { CAMEL_CASE, checkDoc, checkName, checkRecord, firstProblem } from "./music_checks.ts";
import { musicErrors } from "./music_errors.ts";
import type { DrumPiece, ToyInstrument } from "./music_types.ts";

/** The eight pieces of a drum kit, in kit order. */
export const DRUM_PIECES: readonly DrumPiece[] = [
  "kick",
  "snare",
  "shaker",
  "tomLow",
  "tomHigh",
  "woodblock",
  "clap",
  "triangle",
];

/** Pitch zones render with `pitchScale` 0.25..4: the range stays within ±24 semitones. */
const MAX_RANGE_FROM_BASE = 24;

const PITCHED_KEYS = [
  "kind",
  "name",
  "doc",
  "preset",
  "baseNote",
  "range",
  "sustain",
  "releaseMs",
  "gainDb",
];
const DRUM_KEYS = ["kind", "name", "doc", "pieces", "gainDb"];

/**
 * Checks `value` as a Toy Instrument and returns it typed. Throws TAE7961 naming the first bad
 * path with every problem attached: a camelCase name, a description, `kind` "pitched" or "drums";
 * pitched: a valid SFX Preset (TAE7950 rules), `baseNote` 0..127, `range` [low, high] within
 * 0..127 and within `baseNote` ± 24, `sustain` true or false, `releaseMs` 0..1000; drums: a valid
 * preset for each of the eight pieces; `gainDb` −60..12.
 */
export function validateToyInstrument(value: unknown): ToyInstrument {
  const problems = new ProblemList();
  const record = checkRecord(value, "", "{ kind, name, doc, ... }", problems);
  if (record !== undefined) checkInstrumentFields(record, problems);
  const first = firstProblem(problems.problems);
  if (first !== undefined) {
    const instrument = typeof record?.name === "string" ? record.name : "?";
    throw musicErrors.invalidToyInstrument({ instrument, ...first }, problems.problems);
  }
  return value as ToyInstrument;
}

function checkInstrumentFields(instrument: Record<string, unknown>, problems: ProblemList): void {
  const kindOk = checkEnum(instrument.kind, "kind", ["pitched", "drums"], false, problems);
  checkName(instrument.name, "name", CAMEL_CASE, "a camelCase instrument name", problems);
  checkDoc(instrument.doc, "doc", problems);
  checkNumber(instrument.gainDb, "gainDb", { min: -60, max: 12, optional: true }, problems);
  if (!kindOk) return;
  if (instrument.kind === "drums") {
    checkKeys(instrument, DRUM_KEYS, "", problems);
    checkPieces(instrument.pieces, problems);
    return;
  }
  checkKeys(instrument, PITCHED_KEYS, "", problems);
  checkPreset(instrument.preset, "preset", problems);
  const note = { min: 0, max: 127, integer: true };
  const baseOk = checkNumber(instrument.baseNote, "baseNote", note, problems);
  checkRange(instrument.range, baseOk ? instrument.baseNote as number : undefined, problems);
  if (typeof instrument.sustain !== "boolean") problems.add("sustain", "must be true or false");
  checkNumber(instrument.releaseMs, "releaseMs", { min: 0, max: 1000, optional: true }, problems);
}

function checkRange(value: unknown, baseNote: number | undefined, problems: ProblemList): void {
  if (!Array.isArray(value) || value.length !== 2) {
    problems.add("range", "must be a [low, high] pair of MIDI notes");
    return;
  }
  const note = { min: 0, max: 127, integer: true };
  const okLow = checkNumber(value[0], "range[0]", note, problems);
  const okHigh = checkNumber(value[1], "range[1]", note, problems);
  if (!okLow || !okHigh) return;
  if (value[0] > value[1]) {
    problems.add("range", `low ${value[0]} is above high ${value[1]}`);
  } else if (
    baseNote !== undefined &&
    (value[0] < baseNote - MAX_RANGE_FROM_BASE || value[1] > baseNote + MAX_RANGE_FROM_BASE)
  ) {
    problems.add(
      "range",
      `must stay within baseNote ± ${MAX_RANGE_FROM_BASE} (${baseNote - MAX_RANGE_FROM_BASE}..${
        baseNote + MAX_RANGE_FROM_BASE
      }), got ${value[0]}..${value[1]}`,
    );
  }
}

function checkPieces(value: unknown, problems: ProblemList): void {
  const pieces = checkRecord(value, "pieces", "{ kick, snare, ... }", problems);
  if (pieces === undefined) return;
  checkKeys(pieces, DRUM_PIECES, "pieces", problems);
  for (const piece of DRUM_PIECES) {
    const path = join("pieces", piece);
    if (pieces[piece] === undefined) problems.add(path, "is missing; a drum kit names all eight");
    else checkPreset(pieces[piece], path, problems);
  }
}

/** Runs the TAE7950 checks and moves their problems under `path`. */
function checkPreset(value: unknown, path: string, problems: ProblemList): void {
  try {
    validateSfxPreset(value);
  } catch (error) {
    if (!(error instanceof ToyArtError)) throw error;
    for (const problem of error.problems as readonly ValidationProblem[]) {
      problems.add(nested(path, problem.path), problem.message);
    }
  }
}

function nested(path: string, inner: string): string {
  if (inner === "" || inner === "(preset)") return path;
  return join(path, inner);
}
