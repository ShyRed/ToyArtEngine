/**
 * SFX Preset validation (PROC-13, M14 contract §9.1): `validateSfxPreset` checks a value against
 * the preset data model and its limits and throws one TAE7950 that names the path of the first bad
 * value and lists every problem. The types are in `sfx_types.ts`.
 *
 * @module
 */

import { checkEnum, checkKeys, checkNumber, isRecord, join, ProblemList } from "./sfx_checks.ts";
import {
  SFX_DECAY_SCALE_RANGE,
  SFX_MAX_DURATION_MS,
  SFX_MAX_LAYERS,
  SFX_MAX_SAMPLE_RATE,
  SFX_MIN_SAMPLE_RATE,
  SFX_PITCH_SCALE_RANGE,
  SFX_VARIATION_GAIN_DB_RANGE,
} from "./sfx_constants.ts";
import { sfxErrors } from "./sfx_errors.ts";
import { checkLayer } from "./sfx_layer_check.ts";
import { presetDurationMs } from "./sfx_timing.ts";
import type { SfxPreset } from "./sfx_types.ts";

const PRESET_KEYS = [
  "name",
  "doc",
  "layers",
  "jitter",
  "bus",
  "maxVoices",
  "priority",
  "reverbSendDb",
  "caption",
];

/** camelCase, the part of a Sound Reference after "sfx.". */
const PRESET_NAME = /^[a-z][a-zA-Z0-9]*$/;

/**
 * Checks `value` as an SFX Preset and returns it typed. Throws TAE7950 naming the path of the first
 * bad value ("layers[1].pitch.startHz") with every problem attached. Limits: 1..4 layers, a total
 * duration of at most `SFX_MAX_DURATION_MS` (2000), frequencies 20..20000 Hz (slides, arpeggio
 * steps, grain pitch, vibrato, the highest modal mode, the FM modulator and the kazoo's second
 * formant included), modal ratios 1..32, Q 0.1..30, at most 8 arpeggio notes and 8 grains.
 */
export function validateSfxPreset(value: unknown): SfxPreset {
  const problems = new ProblemList();
  const name = isRecord(value) && typeof value.name === "string" ? value.name : "?";
  if (!isRecord(value)) {
    problems.add("(preset)", "must be an object { name, doc, layers, jitter }");
  } else {
    checkPresetFields(value, problems);
    if (problems.problems.length === 0) {
      const duration = presetDurationMs(value as unknown as SfxPreset);
      if (duration > SFX_MAX_DURATION_MS) {
        problems.add(
          "layers",
          `last ${duration} ms; a preset lasts at most ${SFX_MAX_DURATION_MS} ms`,
        );
      }
    }
  }
  throwIfAny(name, problems);
  return value as SfxPreset;
}

function checkPresetFields(value: Record<string, unknown>, problems: ProblemList): void {
  checkKeys(value, PRESET_KEYS, "", problems);
  if (typeof value.name !== "string" || !PRESET_NAME.test(value.name)) {
    problems.add("name", 'must be a camelCase name (the part after "sfx.")');
  }
  if (typeof value.doc !== "string" || value.doc.trim() === "") {
    problems.add("doc", "must be a non-empty description");
  }
  const layers = value.layers;
  if (!Array.isArray(layers) || layers.length < 1 || layers.length > SFX_MAX_LAYERS) {
    problems.add("layers", `must be a list of 1 to ${SFX_MAX_LAYERS} layers`);
  } else {
    layers.forEach((layer, i) => checkLayer(layer, `layers[${i}]`, problems));
  }
  const jitter = value.jitter;
  if (!isRecord(jitter)) {
    problems.add("jitter", "must be an object { pitch, volumeDb }");
  } else {
    checkKeys(jitter, ["pitch", "volumeDb"], "jitter", problems);
    checkNumber(jitter.pitch, "jitter.pitch", { min: 0, max: 1 }, problems);
    checkNumber(jitter.volumeDb, "jitter.volumeDb", { min: 0, max: 24 }, problems);
  }
  checkEnum(value.bus, "bus", ["sfx", "ui"], true, problems);
  checkNumber(value.maxVoices, "maxVoices", {
    min: 1,
    max: 32,
    integer: true,
    optional: true,
  }, problems);
  checkNumber(value.priority, "priority", { min: -1e6, max: 1e6, optional: true }, problems);
  checkNumber(value.reverbSendDb, "reverbSendDb", { min: -60, max: 24, optional: true }, problems);
  if (value.caption !== undefined && (typeof value.caption !== "string" || value.caption === "")) {
    problems.add("caption", "must be a String Table key");
  }
}

/**
 * Checks the options of a render (TAE7950, paths under "options"): `seed` a uint32, `sampleRate`
 * 8000..192000, `variation.pitchScale` 0.25..4, `decayScale` 0.1..4, `gainDb` −60..24.
 */
export function validateRenderOptions(presetName: string, options: unknown): void {
  const problems = new ProblemList();
  if (!isRecord(options)) {
    problems.add("options", "must be an object { seed, sampleRate }");
  } else {
    checkNumber(options.seed, "options.seed", {
      min: 0,
      max: 0xffffffff,
      integer: true,
    }, problems);
    checkNumber(options.sampleRate, "options.sampleRate", {
      min: SFX_MIN_SAMPLE_RATE,
      max: SFX_MAX_SAMPLE_RATE,
    }, problems);
    const variation = options.variation;
    const path = "options.variation";
    if (variation !== undefined) {
      if (!isRecord(variation)) {
        problems.add(path, "must be an object { pitchScale, decayScale, gainDb }");
      } else {
        checkKeys(variation, ["pitchScale", "decayScale", "gainDb"], path, problems);
        const range = (r: readonly [number, number]) => ({ min: r[0], max: r[1], optional: true });
        checkNumber(
          variation.pitchScale,
          join(path, "pitchScale"),
          range(SFX_PITCH_SCALE_RANGE),
          problems,
        );
        checkNumber(
          variation.decayScale,
          join(path, "decayScale"),
          range(SFX_DECAY_SCALE_RANGE),
          problems,
        );
        checkNumber(
          variation.gainDb,
          join(path, "gainDb"),
          range(SFX_VARIATION_GAIN_DB_RANGE),
          problems,
        );
      }
    }
  }
  throwIfAny(presetName, problems);
}

function throwIfAny(preset: string, problems: ProblemList): void {
  const [first] = problems.problems;
  if (first === undefined) return;
  throw sfxErrors.invalidSfxPreset({
    preset,
    path: first.path,
    reason: first.message,
    more: problems.problems.length - 1,
  }, problems.problems);
}
