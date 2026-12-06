/**
 * `validateMusicStyle` (TAE7960, M15 contract §7.1): checks a Music Style against the
 * sequencer's limits and throws one error naming the first bad path with every problem attached.
 *
 * @module
 */

import { checkEnum, checkKeys, checkNumber, join, ProblemList } from "../sfx/sfx_checks.ts";
import { STANDARD_LAYERS } from "./music_constants.ts";
import {
  CAMEL_CASE,
  checkDoc,
  checkList,
  checkName,
  checkRecord,
  firstProblem,
  KEBAB_CASE,
  SECTION_NAME,
} from "./music_checks.ts";
import { musicErrors } from "./music_errors.ts";
import type { MusicStyle } from "./music_types.ts";
import { NOTE_NAMES, parseChord, SCALE_NAMES } from "./theory.ts";

const STYLE_KEYS = [
  "name",
  "doc",
  "bpm",
  "beatsPerBar",
  "swing",
  "humanize",
  "keys",
  "scales",
  "progressions",
  "form",
  "sectionBars",
  "layers",
  "melody",
];
const MELODY_KEYS = [
  "stepwise",
  "thirds",
  "leaps",
  "rangeSemitones",
  "low",
  "high",
  "syncopation",
];
/** Most distinct section names a form may use (a score holds 1..32 sections). */
const MAX_SECTIONS = 32;
/** Chords per progression: one per bar of a 4-bar pattern. */
const PROGRESSION_CHORDS = 4;
/** The interval shares must add up to 1 within this. */
const SHARE_SUM_TOLERANCE = 1e-6;

/**
 * Checks `value` as a Music Style and returns it typed. Throws TAE7960 naming the first bad path
 * ("melody.rangeSemitones") with every problem attached. Limits: kebab-case name, integer tempo
 * range within 40..220, 3 or 4 beats per bar, swing 0.5..0.66, humanize timing 0..30 ms and
 * velocity 0..0.3, known keys and scales, progressions of 4 roman-numeral chords, a form of 1..32
 * section names, 8 or 16 bars per section, standard layer names with camelCase instruments,
 * interval shares that add up to 1, a lead range of 12..17 semitones inside a low..high span of
 * at least an octave.
 */
export function validateMusicStyle(value: unknown): MusicStyle {
  const problems = new ProblemList();
  const record = checkRecord(value, "", "{ name, doc, bpm, ... }", problems);
  if (record !== undefined) checkStyleFields(record, problems);
  const first = firstProblem(problems.problems);
  if (first !== undefined) {
    const style = typeof record?.name === "string" ? record.name : "?";
    throw musicErrors.invalidMusicStyle({ style, ...first }, problems.problems);
  }
  return value as MusicStyle;
}

function checkStyleFields(style: Record<string, unknown>, problems: ProblemList): void {
  checkKeys(style, STYLE_KEYS, "", problems);
  checkName(style.name, "name", KEBAB_CASE, "a kebab-case style id", problems);
  checkDoc(style.doc, "doc", problems);
  checkBpm(style.bpm, problems);
  if (style.beatsPerBar !== 3 && style.beatsPerBar !== 4) {
    problems.add("beatsPerBar", "must be 3 or 4");
  }
  checkNumber(style.swing, "swing", { min: 0.5, max: 0.66 }, problems);
  const humanize = checkRecord(style.humanize, "humanize", "{ timingMs, velocity }", problems);
  if (humanize !== undefined) {
    checkKeys(humanize, ["timingMs", "velocity"], "humanize", problems);
    checkNumber(humanize.timingMs, "humanize.timingMs", { min: 0, max: 30 }, problems);
    checkNumber(humanize.velocity, "humanize.velocity", { min: 0, max: 0.3 }, problems);
  }
  checkList(style.keys, "keys", { min: 1, max: NOTE_NAMES.length }, (key, path) => {
    checkEnum(key, path, NOTE_NAMES, false, problems);
  }, problems);
  checkList(style.scales, "scales", { min: 1, max: SCALE_NAMES.length }, (scale, path) => {
    checkEnum(scale, path, SCALE_NAMES, false, problems);
  }, problems);
  checkList(style.progressions, "progressions", { min: 1, max: 16 }, (progression, path) => {
    checkProgression(progression, path, problems);
  }, problems);
  checkForm(style.form, problems);
  if (style.sectionBars !== 8 && style.sectionBars !== 16) {
    problems.add("sectionBars", "must be 8 or 16");
  }
  checkLayers(style.layers, problems);
  checkMelody(style.melody, problems);
}

function checkBpm(value: unknown, problems: ProblemList): void {
  if (!Array.isArray(value) || value.length !== 2) {
    problems.add("bpm", "must be a [min, max] tempo pair");
    return;
  }
  const rule = { min: 40, max: 220, integer: true };
  const okMin = checkNumber(value[0], "bpm[0]", rule, problems);
  const okMax = checkNumber(value[1], "bpm[1]", rule, problems);
  if (okMin && okMax && value[0] > value[1]) {
    problems.add("bpm", `min ${value[0]} is greater than max ${value[1]}`);
  }
}

function checkProgression(value: unknown, path: string, problems: ProblemList): void {
  if (!Array.isArray(value) || value.length !== PROGRESSION_CHORDS) {
    problems.add(path, `must be a list of ${PROGRESSION_CHORDS} roman-numeral chords`);
    return;
  }
  value.forEach((roman, i) => {
    if (typeof roman !== "string" || parseChord(roman, "C", "major") === undefined) {
      problems.add(
        `${path}[${i}]`,
        `must be a roman-numeral chord (I, ii, iii, IV, V, vi, vii°, bVII, V7, IVmaj7, ...), got ${
          JSON.stringify(roman) ?? "nothing"
        }`,
      );
    }
  });
}

function checkForm(value: unknown, problems: ProblemList): void {
  const form = checkList(value, "form", { min: 1, max: 64 }, (name, path) => {
    checkName(name, path, SECTION_NAME, "a section name (letters, digits, - and _)", problems);
  }, problems);
  if (form !== undefined && new Set(form).size > MAX_SECTIONS) {
    problems.add("form", `names more than ${MAX_SECTIONS} distinct sections`);
  }
}

function checkLayers(value: unknown, problems: ProblemList): void {
  const layers = checkRecord(value, "layers", "{ base, rhythm, ... }", problems);
  if (layers === undefined) return;
  const names = Object.keys(layers);
  if (names.length === 0) problems.add("layers", "must name at least one layer");
  checkKeys(layers, STANDARD_LAYERS, "layers", problems);
  for (const name of names) {
    const path = join("layers", name);
    const layer = checkRecord(layers[name], path, "{ instruments }", problems);
    if (layer === undefined) continue;
    checkKeys(layer, ["instruments", "threshold", "gainDb", "density"], path, problems);
    checkList(layer.instruments, join(path, "instruments"), { min: 1, max: 4 }, (entry, at) => {
      checkName(entry, at, CAMEL_CASE, "a camelCase Toy Instrument name", problems);
    }, problems);
    if (layer.threshold !== null) {
      checkNumber(layer.threshold, join(path, "threshold"), {
        min: 0,
        max: 1,
        optional: true,
      }, problems);
    }
    checkNumber(
      layer.gainDb,
      join(path, "gainDb"),
      { min: -60, max: 12, optional: true },
      problems,
    );
    checkNumber(layer.density, join(path, "density"), { min: 0, max: 1, optional: true }, problems);
  }
}

function checkMelody(value: unknown, problems: ProblemList): void {
  const melody = checkRecord(value, "melody", "{ stepwise, thirds, leaps, ... }", problems);
  if (melody === undefined) return;
  checkKeys(melody, MELODY_KEYS, "melody", problems);
  const share = { min: 0, max: 1 };
  const shares = [
    checkNumber(melody.stepwise, "melody.stepwise", share, problems),
    checkNumber(melody.thirds, "melody.thirds", share, problems),
    checkNumber(melody.leaps, "melody.leaps", share, problems),
  ].every(Boolean);
  if (shares) {
    const sum = (melody.stepwise as number) + (melody.thirds as number) +
      (melody.leaps as number);
    if (Math.abs(sum - 1) > SHARE_SUM_TOLERANCE) {
      problems.add("melody", `stepwise + thirds + leaps must be 1, got ${sum}`);
    }
  }
  checkNumber(melody.rangeSemitones, "melody.rangeSemitones", {
    min: 12,
    max: 17,
    integer: true,
  }, problems);
  const note = { min: 0, max: 127, integer: true };
  const okLow = checkNumber(melody.low, "melody.low", note, problems);
  const okHigh = checkNumber(melody.high, "melody.high", note, problems);
  if (okLow && okHigh && (melody.high as number) - (melody.low as number) < 12) {
    problems.add("melody.high", "must be at least an octave above melody.low");
  }
  checkNumber(melody.syncopation, "melody.syncopation", share, problems);
}
