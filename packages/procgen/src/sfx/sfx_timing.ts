/**
 * How long an SFX Preset sounds (M14 contract §9.2): every layer's delay, envelope (decay times
 * `decayScale`), arpeggio and grain span, plus the 10 ms tail. Independent of the seed, so
 * `sfxLength` is known before rendering (the offline context is created with it).
 *
 * @module
 */

import { SFX_TAIL_MS } from "./sfx_constants.ts";
import type { SfxEnvelope, SfxLayer, SfxPreset, SfxVariation } from "./sfx_types.ts";

/** One note's envelope length with its decay scaled, ms. */
export function noteDurationMs(envelope: SfxEnvelope, decayScale: number): number {
  return envelope.attackMs + envelope.sustainMs + envelope.decayMs * decayScale;
}

/**
 * Length of one layer from the preset's start, ms: the delay plus the longest of the note (or the
 * whole arpeggio, or the grain span) and the click.
 *
 * Grains fit inside `spanMs`: each starts in `[0, spanMs − lengthMs.max]` and lasts its length, so
 * the span ends with the longest grain; a `decayScale` other than 1 stretches only the grain decays.
 */
export function layerDurationMs(layer: SfxLayer, decayScale: number): number {
  const envelope = layer.envelope;
  let body: number;
  if (layer.grains !== undefined) {
    const longest = layer.grains.lengthMs[1];
    const nominal = envelope.attackMs + envelope.sustainMs + envelope.decayMs;
    body = layer.grains.spanMs - longest +
      longest * noteDurationMs(envelope, decayScale) / nominal;
  } else if (layer.arpeggio !== undefined) {
    body = (layer.arpeggio.semitones.length - 1) * layer.arpeggio.stepMs +
      noteDurationMs(envelope, decayScale);
  } else {
    body = noteDurationMs(envelope, decayScale);
  }
  return (layer.delayMs ?? 0) + Math.max(body, layer.clickMs ?? 0);
}

/** Length of the longest layer, ms (without the tail). */
export function presetDurationMs(preset: SfxPreset, variation?: SfxVariation): number {
  const decayScale = variation?.decayScale ?? 1;
  let longest = 0;
  for (const layer of preset.layers) {
    longest = Math.max(longest, layerDurationMs(layer, decayScale));
  }
  return longest;
}

/** Duration in samples renderSfx will return (layers, delays, arpeggios, grains, 10 ms tail). */
export function sfxLength(
  preset: SfxPreset,
  sampleRate: number,
  variation?: SfxVariation,
): number {
  return Math.ceil((presetDurationMs(preset, variation) + SFX_TAIL_MS) * sampleRate / 1000);
}
