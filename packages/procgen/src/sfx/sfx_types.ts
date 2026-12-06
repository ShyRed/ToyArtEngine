/**
 * SFX Preset data (PROC-13, M14 contract §9.1): the sfxr-style parameter sets the SFX synth
 * renders. Types only, so eager code can type option bags; validation and rendering live in
 * `@toyart/procgen/sfx`.
 *
 * @module
 */

/** One SFX voice kind. */
export type SfxWave =
  | "sine"
  | "triangle"
  | "square"
  | "saw"
  | "noise"
  | "pinkNoise"
  | "modal"
  | "fm"
  | "kazoo"
  | "pluck";

/** A number, or a [min, max] range sampled once per variant. */
export type SfxValue = number | readonly [number, number];

/** Linear attack, held sustain, exponential decay to −60 dB. */
export interface SfxEnvelope {
  readonly attackMs: number;
  readonly sustainMs: number;
  readonly decayMs: number;
  /** Level held during sustain, 0..1 (default 1). */
  readonly sustainLevel?: number;
}

/** Pitch of a layer: start, optional slide and vibrato. */
export interface SfxPitch {
  readonly startHz: SfxValue;
  /** Slide target as a ratio of the start (boing 180 → 520 Hz: 2.89; felt body drop: 0.6). */
  readonly slideTo?: number;
  /** Optional middle point ratio for three-point slides (squeak). */
  readonly slideVia?: number;
  /** Default "exponential". */
  readonly slide?: "linear" | "exponential";
  readonly vibratoHz?: number;
  /** Fraction of the frequency. */
  readonly vibratoDepth?: number;
  /** Vibrato rate at the end relative to the start (boing "slowing": 0.5). Default 1. */
  readonly vibratoEndRatio?: number;
}

/** A filter on a layer, optionally sweeping. */
export interface SfxFilter {
  readonly type: "lowpass" | "highpass" | "bandpass";
  readonly hz: SfxValue;
  /** Sweep target, Hz (whoosh 600 → 2500). */
  readonly toHz?: number;
  /** Default 0.707. */
  readonly q?: number;
}

/** One voice of a preset. */
export interface SfxLayer {
  readonly wave: SfxWave;
  readonly gainDb?: number;
  readonly delayMs?: number;
  readonly envelope: SfxEnvelope;
  /** Required for every wave but noise and pinkNoise; `pluck` takes no slide and no vibrato. */
  readonly pitch?: SfxPitch;
  /** Square duty, 0.05..0.95, default 0.5. */
  readonly duty?: number;
  readonly fm?: { readonly ratio: number; readonly index: number };
  /** Modal frequency ratios 1..32, 1..6 entries, the first 1 (the fundamental). */
  readonly modes?: readonly number[];
  /** Kazoo formant, Hz (20..8333: the second formant sits at 2.4 × it). */
  readonly formantHz?: number;
  /** 0..2 filters, applied in order. */
  readonly filters?: readonly SfxFilter[];
  /** Amplitude wobble. */
  readonly wobble?: { readonly hz: number; readonly depth: number };
  /** Notes in semitones from the start pitch, one envelope each. */
  readonly arpeggio?: {
    readonly semitones: readonly number[];
    readonly stepMs: number;
    readonly shuffle?: boolean;
  };
  /** Repeats the layer as grains inside `spanMs` with random gaps and per-grain pitch. */
  readonly grains?: {
    readonly count: readonly [number, number];
    readonly lengthMs: readonly [number, number];
    readonly spanMs: number;
  };
  /** A white-noise click at the start, ms. */
  readonly clickMs?: number;
}

/** A named parameter set the SFX synth renders (`sfx.<name>`). */
export interface SfxPreset {
  /** camelCase, the part after "sfx.". */
  readonly name: string;
  readonly doc: string;
  /** 1..4 layers. */
  readonly layers: readonly SfxLayer[];
  /** Per-play jitter: pitch fraction (±) and volume dB (±). */
  readonly jitter: { readonly pitch: number; readonly volumeDb: number };
  /** Default "sfx". */
  readonly bus?: "sfx" | "ui";
  /** Default 4. */
  readonly maxVoices?: number;
  readonly priority?: number;
  readonly reverbSendDb?: number;
  /** Optional caption String Table key. */
  readonly caption?: string;
}

/** Render-time changes a Surface or caller applies (part of the cache key). */
export interface SfxVariation {
  /** Multiplies every frequency, default 1. */
  readonly pitchScale?: number;
  /** Multiplies decay times, default 1. */
  readonly decayScale?: number;
  /** Default 0. */
  readonly gainDb?: number;
}
