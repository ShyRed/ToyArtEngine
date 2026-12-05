/**
 * TEMPORARY stand-in for stream A's SFX DSP (M14 contract §9.2), written by stream B2 only so the
 * audio sound sources compile and test in isolation. The integrator replaces this file with stream
 * A's real `render_sfx.ts`; nothing here is the real DSP (a sine or noise per layer through a
 * linear-attack, exponential-decay envelope).
 *
 * @module
 */

import { deriveSeed, SeededRandom } from "@toyart/core";
import type { SfxLayer, SfxPreset, SfxValue, SfxVariation } from "./sfx_types.ts";

/** Peak of every rendered SFX (−6 dBFS). */
export const SFX_PEAK = 0.5;
/** Longest SFX, ms. */
export const SFX_MAX_DURATION_MS = 2000;
/** Silence appended after the last layer, ms. */
const TAIL_MS = 10;

/** Options of one render. */
export interface RenderSfxOptions {
  /** uint32. */
  readonly seed: number;
  /** 8000..192000. */
  readonly sampleRate: number;
  readonly variation?: SfxVariation;
}

/** Duration in samples {@link renderSfx} returns. */
export function sfxLength(preset: SfxPreset, sampleRate: number, variation?: SfxVariation): number {
  const decayScale = variation?.decayScale ?? 1;
  let maxMs = 0;
  for (const layer of preset.layers) {
    const envelope = layer.envelope;
    const ms = (layer.delayMs ?? 0) + envelope.attackMs + envelope.sustainMs +
      envelope.decayMs * decayScale;
    if (ms > maxMs) maxMs = ms;
  }
  return Math.ceil(((Math.min(maxMs, SFX_MAX_DURATION_MS) + TAIL_MS) / 1000) * sampleRate);
}

/** The seed of variant `index` of `presetName`. */
export function sfxVariantSeed(presetName: string, index: number): number {
  return deriveSeed(0, "sfx", presetName, index);
}

/** Renders a preset to mono samples, peak-normalized to {@link SFX_PEAK}. */
export function renderSfx(preset: SfxPreset, options: RenderSfxOptions): Float32Array {
  const { sampleRate, variation } = options;
  const length = sfxLength(preset, sampleRate, variation);
  const mix = new Float64Array(length);
  const random = new SeededRandom(options.seed >>> 0);
  const pitchScale = variation?.pitchScale ?? 1;
  const decayScale = variation?.decayScale ?? 1;
  for (const layer of preset.layers) {
    renderLayer(mix, layer, random, sampleRate, pitchScale, decayScale);
  }
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(mix[i]));
  const out = new Float32Array(length);
  const scale = peak > 0 ? SFX_PEAK / peak : 0;
  for (let i = 0; i < length; i++) out[i] = mix[i] * scale;
  return out;
}

function renderLayer(
  mix: Float64Array,
  layer: SfxLayer,
  random: SeededRandom,
  sampleRate: number,
  pitchScale: number,
  decayScale: number,
): void {
  const envelope = layer.envelope;
  const gain = Math.pow(10, (layer.gainDb ?? 0) / 20);
  const start = Math.round(((layer.delayMs ?? 0) / 1000) * sampleRate);
  const attack = (envelope.attackMs / 1000) * sampleRate;
  const sustain = (envelope.sustainMs / 1000) * sampleRate;
  const decay = Math.max(1, ((envelope.decayMs * decayScale) / 1000) * sampleRate);
  const level = envelope.sustainLevel ?? 1;
  const hz = sample(layer.pitch?.startHz ?? 440, random) * pitchScale;
  const noisy = layer.wave === "noise" || layer.wave === "pinkNoise";
  let phase = 0;
  for (let i = start; i < mix.length; i++) {
    const t = i - start;
    let amp: number;
    if (t < attack) amp = attack > 0 ? (t / attack) * level : level;
    else if (t < attack + sustain) amp = level;
    else amp = level * Math.exp((-6.907755 * (t - attack - sustain)) / decay);
    const value = noisy ? random.range(-1, 1) : Math.sin(phase * 2 * Math.PI);
    phase += hz / sampleRate;
    phase -= Math.floor(phase);
    mix[i] += value * amp * gain;
  }
}

function sample(value: SfxValue, random: SeededRandom): number {
  return typeof value === "number" ? value : random.range(value[0], value[1]);
}

/** FNV-1a over the Float32 bit patterns, as 8 hex digits. */
export function hashSamples(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Minimal shape check (the real validation reports TAE7950 with paths). */
export function validateSfxPreset(value: unknown): SfxPreset {
  const preset = value as SfxPreset;
  if (
    typeof preset !== "object" || preset === null || typeof preset.name !== "string" ||
    !/^[a-z][a-zA-Z0-9]{0,47}$/.test(preset.name) || !Array.isArray(preset.layers) ||
    preset.layers.length < 1 || preset.layers.length > 4
  ) {
    throw new Error("TAE7950 Invalid SFX Preset (temporary validation)");
  }
  return preset;
}

function simple(name: string, wave: SfxLayer["wave"], hz: number, decayMs: number): SfxPreset {
  return {
    name,
    doc: `Temporary ${name} stand-in.`,
    layers: [{ wave, envelope: { attackMs: 1, sustainMs: 0, decayMs }, pitch: { startHz: hz } }],
    jitter: { pitch: 0.05, volumeDb: 1 },
    ...(name.startsWith("ui") ? { bus: "ui" as const } : {}),
  };
}

/** The shipped preset names with stand-in data. */
export const SHIPPED_SFX_PRESETS: Readonly<Record<string, SfxPreset>> = Object.freeze({
  plink: simple("plink", "sine", 1800, 120),
  pop: simple("pop", "sine", 600, 60),
  boing: simple("boing", "triangle", 180, 300),
  feltThump: simple("feltThump", "sine", 110, 90),
  woodClack: simple("woodClack", "sine", 900, 70),
  paperRustle: simple("paperRustle", "noise", 0, 150),
  whoosh: simple("whoosh", "noise", 0, 250),
  sparkle: simple("sparkle", "sine", 2400, 300),
  bonk: simple("bonk", "sine", 300, 120),
  squeak: simple("squeak", "sine", 1200, 150),
  uiClick: simple("uiClick", "sine", 1500, 30),
  uiTick: simple("uiTick", "sine", 2000, 20),
  splash: simple("splash", "noise", 0, 300),
  powerUp: simple("powerUp", "square", 400, 400),
  hurt: simple("hurt", "saw", 220, 200),
  plasticClick: simple("plasticClick", "sine", 1800, 60),
});
