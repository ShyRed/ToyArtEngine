/**
 * Living props, VFX, audio feel and UI token sections of a Style Preset (M01 contract §4).
 *
 * @module
 */

import type { Hex } from "@toyart/core";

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

/** Audio feel. */
export interface AudioFeel {
  reverb: { decayS: number; wet: number };
  /** dB trims. */
  buses: { music: number; sfx: number; ui: number; ambience: number };
  /** Sequencer style id from audio-style.md, e.g. "cozy-village". */
  musicStyle: string;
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
