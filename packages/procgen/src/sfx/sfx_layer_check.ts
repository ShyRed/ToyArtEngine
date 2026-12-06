/**
 * The checks of one SFX layer (internal, M14 contract §9.1): wave, envelope, pitch, wave-specific
 * fields, filters, wobble, arpeggio and grains, each problem with the path of the bad value.
 *
 * @module
 */

import {
  checkEnum,
  checkKeys,
  checkNumber,
  checkValue,
  isRecord,
  join,
  type ProblemList,
} from "./sfx_checks.ts";
import {
  SFX_GRAIN_PITCH_SEMITONES,
  SFX_KAZOO_SECOND_FORMANT,
  SFX_MAX_ARPEGGIO_NOTES,
  SFX_MAX_DURATION_MS,
  SFX_MAX_FILTERS,
  SFX_MAX_GRAINS,
  SFX_MAX_HZ,
  SFX_MAX_MODES,
  SFX_MAX_Q,
  SFX_MIN_HZ,
  SFX_MIN_Q,
} from "./sfx_constants.ts";
import { semitoneRatio } from "./sfx_notes.ts";
import type { SfxWave } from "./sfx_types.ts";

/** Every SFX wave. */
export const SFX_WAVES: readonly SfxWave[] = [
  "sine",
  "triangle",
  "square",
  "saw",
  "noise",
  "pinkNoise",
  "modal",
  "fm",
  "kazoo",
  "pluck",
];

const LAYER_KEYS = [
  "wave",
  "gainDb",
  "delayMs",
  "envelope",
  "pitch",
  "duty",
  "fm",
  "modes",
  "formantHz",
  "filters",
  "wobble",
  "arpeggio",
  "grains",
  "clickMs",
];
const PITCH_KEYS = [
  "startHz",
  "slideTo",
  "slideVia",
  "slide",
  "vibratoHz",
  "vibratoDepth",
  "vibratoEndRatio",
];
const HZ = { min: SFX_MIN_HZ, max: SFX_MAX_HZ };
const MS = { min: 0, max: SFX_MAX_DURATION_MS };
const RATIO = { min: 0, max: 100, exclusiveMin: true, optional: true };

/** Checks `value` as the layer at `path` (`layers[i]`). */
export function checkLayer(value: unknown, path: string, problems: ProblemList): void {
  if (!isRecord(value)) {
    problems.add(path, "must be an object");
    return;
  }
  checkKeys(value, LAYER_KEYS, path, problems);
  const waveOk = checkEnum(value.wave, join(path, "wave"), SFX_WAVES, false, problems);
  const wave = value.wave as SfxWave;
  checkNumber(value.gainDb, join(path, "gainDb"), { min: -60, max: 24, optional: true }, problems);
  checkNumber(value.delayMs, join(path, "delayMs"), { ...MS, optional: true }, problems);
  checkEnvelope(value.envelope, join(path, "envelope"), problems);

  const pitched = waveOk && wave !== "noise" && wave !== "pinkNoise";
  if (value.pitch === undefined) {
    if (pitched) problems.add(join(path, "pitch"), `is required for wave "${wave}"`);
  } else {
    checkPitch(value, path, problems);
    if (waveOk && wave === "pluck") checkPluckPitch(value.pitch, join(path, "pitch"), problems);
  }

  checkNumber(value.duty, join(path, "duty"), { min: 0.05, max: 0.95, optional: true }, problems);
  checkFm(value.fm, join(path, "fm"), waveOk && wave === "fm", problems);
  checkModes(value.modes, join(path, "modes"), waveOk && wave === "modal", problems);
  if (value.formantHz === undefined && waveOk && wave === "kazoo") {
    problems.add(join(path, "formantHz"), 'is required for wave "kazoo"');
  } else {
    // The second formant sits at 2.4 × formantHz and must stay within the limit too.
    checkNumber(value.formantHz, join(path, "formantHz"), {
      min: SFX_MIN_HZ,
      max: SFX_MAX_HZ / SFX_KAZOO_SECOND_FORMANT,
      optional: true,
    }, problems);
  }
  checkFilters(value.filters, join(path, "filters"), problems);
  checkWobble(value.wobble, join(path, "wobble"), problems);
  checkArpeggio(value.arpeggio, join(path, "arpeggio"), problems);
  checkGrains(value.grains, join(path, "grains"), problems);
  if (value.arpeggio !== undefined && value.grains !== undefined) {
    problems.add(join(path, "grains"), "a layer has an arpeggio or grains, not both");
  }
  checkNumber(value.clickMs, join(path, "clickMs"), {
    min: 0,
    max: 50,
    exclusiveMin: true,
    optional: true,
  }, problems);
}

/** Pitch fields a `pluck` string cannot follow: it keeps the pitch it was tuned to (M15 §6.2). */
const PLUCK_REJECTED_PITCH_KEYS = [
  "slideTo",
  "slideVia",
  "slide",
  "vibratoHz",
  "vibratoDepth",
  "vibratoEndRatio",
];

function checkPluckPitch(pitch: unknown, path: string, problems: ProblemList): void {
  if (!isRecord(pitch)) return;
  for (const key of PLUCK_REJECTED_PITCH_KEYS) {
    if (pitch[key] === undefined) continue;
    problems.add(join(path, key), 'is not supported on wave "pluck" (a string keeps its pitch)');
  }
}

function checkEnvelope(value: unknown, path: string, problems: ProblemList): void {
  if (!isRecord(value)) {
    problems.add(path, "must be an object { attackMs, sustainMs, decayMs }");
    return;
  }
  checkKeys(value, ["attackMs", "sustainMs", "decayMs", "sustainLevel"], path, problems);
  const ok = [
    checkNumber(value.attackMs, join(path, "attackMs"), MS, problems),
    checkNumber(value.sustainMs, join(path, "sustainMs"), MS, problems),
    checkNumber(value.decayMs, join(path, "decayMs"), MS, problems),
  ].every(Boolean);
  if (
    ok && (value.attackMs as number) + (value.sustainMs as number) + (value.decayMs as number) <= 0
  ) {
    problems.add(path, "attackMs + sustainMs + decayMs must be above 0");
  }
  checkNumber(value.sustainLevel, join(path, "sustainLevel"), {
    min: 0,
    max: 1,
    optional: true,
  }, problems);
}

/** Checks the pitch fields and that every frequency the layer reaches stays in 20..20000 Hz. */
function checkPitch(layer: Record<string, unknown>, path: string, problems: ProblemList): void {
  const pitchPath = join(path, "pitch");
  const pitch = layer.pitch;
  if (!isRecord(pitch)) {
    problems.add(pitchPath, "must be an object { startHz, ... }");
    return;
  }
  checkKeys(pitch, PITCH_KEYS, pitchPath, problems);
  const start = checkValue(pitch.startHz, join(pitchPath, "startHz"), HZ, problems);
  const okTo = checkNumber(pitch.slideTo, join(pitchPath, "slideTo"), RATIO, problems);
  const okVia = checkNumber(pitch.slideVia, join(pitchPath, "slideVia"), RATIO, problems);
  checkEnum(pitch.slide, join(pitchPath, "slide"), ["linear", "exponential"], true, problems);
  checkNumber(pitch.vibratoHz, join(pitchPath, "vibratoHz"), {
    min: 0,
    max: 100,
    optional: true,
  }, problems);
  checkNumber(pitch.vibratoDepth, join(pitchPath, "vibratoDepth"), {
    min: 0,
    max: 1,
    optional: true,
  }, problems);
  checkNumber(pitch.vibratoEndRatio, join(pitchPath, "vibratoEndRatio"), RATIO, problems);
  if (start === undefined || !okTo || !okVia) return;

  const ratios = [1, (pitch.slideTo as number | undefined) ?? 1];
  if (pitch.slideVia !== undefined) ratios.push(pitch.slideVia as number);
  let low = Math.min(...ratios);
  let high = Math.max(...ratios);
  const arpeggio = layer.arpeggio as { semitones?: unknown } | undefined;
  if (Array.isArray(arpeggio?.semitones) && arpeggio.semitones.every(Number.isFinite)) {
    low *= semitoneRatio(Math.min(0, ...arpeggio.semitones));
    high *= semitoneRatio(Math.max(0, ...arpeggio.semitones));
  }
  if (layer.grains !== undefined) {
    low *= semitoneRatio(-SFX_GRAIN_PITCH_SEMITONES);
    high *= semitoneRatio(SFX_GRAIN_PITCH_SEMITONES);
  }
  const depth = pitch.vibratoHz !== 0 && isFiniteNumber(pitch.vibratoDepth)
    ? pitch.vibratoDepth
    : 0;
  const lowest = start[0] * low * (1 - depth);
  const highest = start[1] * high * (1 + depth);
  if (lowest < SFX_MIN_HZ || highest > SFX_MAX_HZ) {
    const reached = lowest < SFX_MIN_HZ ? lowest : highest;
    problems.add(
      pitchPath,
      `reaches ${
        reached.toFixed(1)
      } Hz with its slide, arpeggio, grains or vibrato; frequencies stay within ${SFX_MIN_HZ}..${SFX_MAX_HZ} Hz`,
    );
    return;
  }
  // Frequencies above the carrier: the highest modal mode and the FM modulator.
  const modes = layer.modes;
  if (layer.wave === "modal" && Array.isArray(modes) && modes.every(isFiniteNumber)) {
    checkAbove(highest * Math.max(...modes), join(path, "modes"), "its highest mode", problems);
  }
  const fm = layer.fm as { ratio?: unknown } | undefined;
  if (layer.wave === "fm" && isFiniteNumber(fm?.ratio)) {
    checkAbove(highest * fm.ratio, join(join(path, "fm"), "ratio"), "its modulator", problems);
  }
}

/** A frequency derived from the carrier must stay at or below SFX_MAX_HZ. */
function checkAbove(hz: number, path: string, what: string, problems: ProblemList): void {
  if (hz <= SFX_MAX_HZ) return;
  problems.add(
    path,
    `puts ${what} at ${hz.toFixed(1)} Hz; frequencies stay within ${SFX_MIN_HZ}..${SFX_MAX_HZ} Hz`,
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function checkFm(value: unknown, path: string, required: boolean, problems: ProblemList): void {
  if (value === undefined) {
    if (required) problems.add(path, 'is required for wave "fm" ({ ratio, index })');
    return;
  }
  if (!isRecord(value)) return problems.add(path, "must be an object { ratio, index }");
  checkKeys(value, ["ratio", "index"], path, problems);
  checkNumber(value.ratio, join(path, "ratio"), { min: 0, max: 32, exclusiveMin: true }, problems);
  checkNumber(value.index, join(path, "index"), { min: 0, max: 50 }, problems);
}

function checkModes(value: unknown, path: string, required: boolean, problems: ProblemList): void {
  if (value === undefined) {
    if (required) problems.add(path, 'is required for wave "modal"');
    return;
  }
  if (!Array.isArray(value) || value.length < 1 || value.length > SFX_MAX_MODES) {
    return problems.add(path, `must be a list of 1 to ${SFX_MAX_MODES} frequency ratios`);
  }
  value.forEach((ratio, i) => {
    // At least 1: mode k decays over decay / ratio, so a lower mode would outlast the note.
    checkNumber(ratio, `${path}[${i}]`, { min: 1, max: 32 }, problems);
  });
  if (value[0] !== 1) problems.add(`${path}[0]`, `must be 1 (the fundamental), got ${value[0]}`);
}

function checkFilters(value: unknown, path: string, problems: ProblemList): void {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length > SFX_MAX_FILTERS) {
    return problems.add(path, `must be a list of at most ${SFX_MAX_FILTERS} filters`);
  }
  value.forEach((filter, i) => {
    const filterPath = `${path}[${i}]`;
    if (!isRecord(filter)) return problems.add(filterPath, "must be an object { type, hz }");
    checkKeys(filter, ["type", "hz", "toHz", "q"], filterPath, problems);
    const types = ["lowpass", "highpass", "bandpass"];
    checkEnum(filter.type, join(filterPath, "type"), types, false, problems);
    checkValue(filter.hz, join(filterPath, "hz"), HZ, problems);
    checkNumber(filter.toHz, join(filterPath, "toHz"), { ...HZ, optional: true }, problems);
    checkNumber(filter.q, join(filterPath, "q"), {
      min: SFX_MIN_Q,
      max: SFX_MAX_Q,
      optional: true,
    }, problems);
  });
}

function checkWobble(value: unknown, path: string, problems: ProblemList): void {
  if (value === undefined) return;
  if (!isRecord(value)) return problems.add(path, "must be an object { hz, depth }");
  checkKeys(value, ["hz", "depth"], path, problems);
  checkNumber(value.hz, join(path, "hz"), { min: 0, max: 100, exclusiveMin: true }, problems);
  checkNumber(value.depth, join(path, "depth"), { min: 0, max: 1 }, problems);
}

function checkArpeggio(value: unknown, path: string, problems: ProblemList): void {
  if (value === undefined) return;
  if (!isRecord(value)) return problems.add(path, "must be an object { semitones, stepMs }");
  checkKeys(value, ["semitones", "stepMs", "shuffle"], path, problems);
  const notes = value.semitones;
  if (!Array.isArray(notes) || notes.length < 1 || notes.length > SFX_MAX_ARPEGGIO_NOTES) {
    problems.add(
      join(path, "semitones"),
      `must be a list of 1 to ${SFX_MAX_ARPEGGIO_NOTES} semitone offsets`,
    );
  } else {
    notes.forEach((s, i) => {
      checkNumber(s, `${join(path, "semitones")}[${i}]`, { min: -48, max: 48 }, problems);
    });
  }
  checkNumber(value.stepMs, join(path, "stepMs"), MS, problems);
  if (value.shuffle !== undefined && typeof value.shuffle !== "boolean") {
    problems.add(join(path, "shuffle"), "must be true or false");
  }
}

function checkGrains(value: unknown, path: string, problems: ProblemList): void {
  if (value === undefined) return;
  if (!isRecord(value)) {
    return problems.add(path, "must be an object { count, lengthMs, spanMs }");
  }
  checkKeys(value, ["count", "lengthMs", "spanMs"], path, problems);
  const count = checkPair(value.count, join(path, "count"), {
    min: 1,
    max: SFX_MAX_GRAINS,
    integer: true,
  }, problems);
  const length = checkPair(value.lengthMs, join(path, "lengthMs"), {
    min: 0,
    max: SFX_MAX_DURATION_MS,
    exclusiveMin: true,
  }, problems);
  const spanOk = checkNumber(value.spanMs, join(path, "spanMs"), MS, problems);
  if (
    count !== undefined && length !== undefined && spanOk && (value.spanMs as number) < length[1]
  ) {
    problems.add(join(path, "spanMs"), `must be at least lengthMs max (${length[1]})`);
  }
}

/** A required `[min, max]` pair (a single number is not enough). */
function checkPair(
  value: unknown,
  path: string,
  rule: { min: number; max: number; integer?: boolean; exclusiveMin?: boolean },
  problems: ProblemList,
): readonly [number, number] | undefined {
  if (!Array.isArray(value)) {
    problems.add(path, "must be a [min, max] pair");
    return undefined;
  }
  return checkValue(value, path, rule, problems);
}
