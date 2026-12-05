/**
 * Renders one layer of an SFX Preset into the preset's float64 mix (M14 contract §9.2): samples
 * the layer's ranges, plays its notes, adds the click, runs the filters (sweeping across the
 * layer), applies the wobble and the layer gain, and adds it at the layer's delay.
 *
 * @module
 */

import type { SeededRandom } from "@toyart/core";
import type { EnvelopeTimes } from "./envelope.ts";
import { StateVariableFilter, sweepHz } from "./filters.ts";
import { whiteNoise } from "./noise.ts";
import { createNoteVoice } from "./note_voice.ts";
import { PitchCurve, type ResolvedPitch } from "./pitch_curve.ts";
import { SFX_DEFAULT_Q, SFX_NYQUIST_FRACTION } from "./sfx_constants.ts";
import { layerNotes, type SfxNote } from "./sfx_notes.ts";
import { layerDurationMs } from "./sfx_timing.ts";
import type { SfxLayer, SfxValue } from "./sfx_types.ts";

/** Level of the start click relative to the layer's notes. */
const CLICK_GAIN = 0.5;

/** What one layer render needs besides the layer. */
export interface LayerRenderContext {
  readonly sampleRate: number;
  /** `SfxVariation.pitchScale` (default 1). */
  readonly pitchScale: number;
  /** `SfxVariation.decayScale` (default 1). */
  readonly decayScale: number;
  /** Draws the layer's ranges, arpeggio order and grains. */
  readonly random: SeededRandom;
  /** Draws the layer's noise and click samples. */
  readonly noise: SeededRandom;
}

/** A value, or a draw from its `[min, max]` range. */
export function sampleValue(value: SfxValue, random: SeededRandom): number {
  return typeof value === "number" ? value : random.range(value[0], value[1]);
}

interface ResolvedFilter {
  readonly type: "lowpass" | "highpass" | "bandpass";
  readonly hz: number;
  readonly toHz: number | undefined;
  readonly q: number;
}

/**
 * Adds `layer` to `out` (the preset's mix, `sfxLength` samples). Draws in a fixed order: the
 * start pitch, each filter's cutoff, then the notes (`layerNotes`).
 */
export function renderLayer(layer: SfxLayer, out: Float64Array, context: LayerRenderContext): void {
  const { sampleRate, pitchScale, random } = context;
  const pitch = resolvePitch(layer, random, pitchScale);
  const filters: ResolvedFilter[] = (layer.filters ?? []).map((filter) => ({
    type: filter.type,
    hz: sampleValue(filter.hz, random) * pitchScale,
    toHz: filter.toHz === undefined ? undefined : filter.toHz * pitchScale,
    q: filter.q ?? SFX_DEFAULT_Q,
  }));
  const notes = layerNotes(layer, random);

  const delayMs = layer.delayMs ?? 0;
  const start = Math.round(delayMs * sampleRate / 1000);
  const wanted = Math.ceil(
    (layerDurationMs(layer, context.decayScale) - delayMs) * sampleRate / 1000,
  );
  const length = Math.max(0, Math.min(wanted, out.length - start));
  if (length === 0) return;
  const buffer = new Float64Array(length);

  for (const note of notes) renderNote(layer, pitch, note, buffer, context);
  if (layer.clickMs !== undefined) addClick(buffer, layer.clickMs, context);
  for (const filter of filters) applyFilter(buffer, filter, sampleRate);
  if (layer.wobble !== undefined) applyWobble(buffer, layer.wobble, sampleRate);

  const gain = Math.pow(10, (layer.gainDb ?? 0) / 20);
  for (let i = 0; i < length; i++) out[start + i] += buffer[i] * gain;
}

function resolvePitch(
  layer: SfxLayer,
  random: SeededRandom,
  pitchScale: number,
): ResolvedPitch | undefined {
  const pitch = layer.pitch;
  if (pitch === undefined) return undefined;
  return {
    startHz: sampleValue(pitch.startHz, random) * pitchScale,
    slideTo: pitch.slideTo ?? 1,
    slideVia: pitch.slideVia,
    slide: pitch.slide ?? "exponential",
    vibratoHz: pitch.vibratoHz ?? 0,
    vibratoDepth: pitch.vibratoDepth ?? 0,
    vibratoEndRatio: pitch.vibratoEndRatio ?? 1,
  };
}

function renderNote(
  layer: SfxLayer,
  pitch: ResolvedPitch | undefined,
  note: SfxNote,
  buffer: Float64Array,
  context: LayerRenderContext,
): void {
  const { sampleRate } = context;
  const scale = note.timeScale / 1000;
  const envelope: EnvelopeTimes = {
    attack: layer.envelope.attackMs * scale,
    sustain: layer.envelope.sustainMs * scale,
    decay: layer.envelope.decayMs * context.decayScale * scale,
    sustainLevel: layer.envelope.sustainLevel ?? 1,
  };
  const noteSeconds = envelope.attack + envelope.sustain + envelope.decay;
  const formantHz = (layer.formantHz ?? 0) * context.pitchScale;
  const voice = createNoteVoice(layer, envelope, formantHz, sampleRate, context.noise);
  const curve = pitch === undefined
    ? undefined
    : new PitchCurve(pitch, note.pitchScale, noteSeconds, sampleRate);
  const highest = sampleRate * SFX_NYQUIST_FRACTION;

  const first = Math.round(note.offsetMs * sampleRate / 1000);
  const count = Math.min(Math.ceil(noteSeconds * sampleRate), buffer.length - first);
  for (let i = 0; i < count; i++) {
    const t = i / sampleRate;
    const hz = curve === undefined ? 0 : Math.min(curve.next(t), highest);
    buffer[first + i] += voice.next(hz, t);
  }
}

function addClick(buffer: Float64Array, clickMs: number, context: LayerRenderContext): void {
  const count = Math.min(Math.round(clickMs * context.sampleRate / 1000), buffer.length);
  for (let i = 0; i < count; i++) {
    buffer[i] += whiteNoise(context.noise) * CLICK_GAIN * (1 - i / count);
  }
}

function applyFilter(buffer: Float64Array, filter: ResolvedFilter, sampleRate: number): void {
  const svf = new StateVariableFilter(filter.type, filter.hz, filter.q, sampleRate);
  const last = Math.max(1, buffer.length - 1);
  for (let i = 0; i < buffer.length; i++) {
    if (filter.toHz !== undefined) svf.setCutoff(sweepHz(filter.hz, filter.toHz, i / last));
    buffer[i] = svf.process(buffer[i]);
  }
}

/** Amplitude wobble: dips from 1 to `1 − depth` and back, `hz` times a second. */
function applyWobble(
  buffer: Float64Array,
  wobble: { readonly hz: number; readonly depth: number },
  sampleRate: number,
): void {
  const step = 2 * Math.PI * wobble.hz / sampleRate;
  for (let i = 0; i < buffer.length; i++) {
    buffer[i] *= 1 - wobble.depth * (0.5 - 0.5 * Math.cos(step * i));
  }
}
