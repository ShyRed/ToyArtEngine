/**
 * Living props, VFX, audio feel and UI token sections of a Style Preset (M01 contract §4).
 *
 * @module
 */

import type { Hex } from "@toyart/core";
import type { SfxRole } from "../sfx_roles.ts";

/** Living props: faces, blinking, beat bop. */
export interface LivingStyle {
  faces: boolean;
  blinkIntervalS: [number, number];
  beatBop: { enabled: boolean; squash: number; fallbackBpm: number };
  /** Decor with these tags gets faces + beatBop (transformation events). */
  awakenTags: string[];
}

/** Particle defaults. */
export interface VfxStyle {
  gravityScale: number;
  sizeScale: number;
  countScale: number;
  palette: string[];
}

/**
 * Audio Feel (STY-11, M14 contract §13): reverb, bus trims, music style, Listener and SFX roles.
 * Blends: numbers lerp; `listener`, `musicStyle` and `sfx.roles` take the dominant preset's value.
 */
export interface AudioFeel {
  reverb: { decayS: number; wet: number };
  /** dB trims. */
  buses: { music: number; sfx: number; ui: number; ambience: number };
  /** Sequencer style id from audio-style.md, e.g. "cozy-village". */
  musicStyle: string;
  /** Where the Listener sits: at the camera target, or on the camera plane (M14 §7.2). */
  listener: "target" | "cameraPlane";
  /** Lateral panning width 0..1 (M14 §7.3). */
  stereoWidth: number;
  /** SFX character. */
  sfx: {
    /** Added to every SFX Preset's pitch, semitones (-12..12). */
    pitchSemitones: number;
    /** Sound Reference per role (`feel.<role>`); must be `sfx.*` or `audio.*`. */
    roles: Record<SfxRole, string>;
  };
}

/** UI tokens written as `--toy-*` CSS custom properties on the Overlay root. */
export interface UiTokens {
  radius: { s: number; m: number; l: number };
  borderWidth: number;
  depth: number;
  fontDisplay: string;
  fontBody: string;
  /** Written as --toy-color-<key>; contrast rules in principles.md §11.1. */
  colors: Record<
    | "panel"
    | "border"
    | "primary"
    | "on-primary"
    | "secondary"
    | "on-secondary"
    | "success"
    | "warning"
    | "danger"
    | "text"
    | "focus",
    Hex
  >;
}
