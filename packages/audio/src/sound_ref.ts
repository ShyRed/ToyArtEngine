/**
 * Sound References (ADR 0094, M14 contract §4.1): the one string that names a sound, an
 * `audio.*` Asset ID, an `sfx.*` SFX Preset or a `feel.*` role of the active Style Preset.
 *
 * @module
 */

import type { SoundRef } from "./audio_types.ts";
import { audioErrors } from "./audio_errors.ts";

/**
 * The Audio Feel SFX roles a `feel.<role>` reference may name (§13). Mirrors style's `SFX_ROLES`;
 * kept here so the eager audio module does not depend on the Style Preset v2 schema.
 */
export const FEEL_ROLES = [
  "jump",
  "land",
  "footstep",
  "pickup",
  "bump",
  "hurt",
  "uiConfirm",
  "uiHover",
  "uiMove",
  "uiBack",
  "uiOpen",
  "uiClose",
] as const;
/** One Audio Feel SFX role (style's `SfxRole`). */
export type FeelRole = typeof FEEL_ROLES[number];

/** A parsed Sound Reference. */
export type ParsedSoundRef =
  /** An `audio` Asset ID (the whole reference, prefix included). */
  | { readonly kind: "asset"; readonly id: string }
  /** A camelCase SFX Preset name (the part after `sfx.`). */
  | { readonly kind: "sfx"; readonly preset: string }
  /** An Audio Feel role. */
  | { readonly kind: "feel"; readonly role: FeelRole };

/** SFX Preset names: camelCase, at most 48 characters. */
export const SFX_NAME_PATTERN = /^[a-z][a-zA-Z0-9]{0,47}$/;
/** `audio` Asset IDs: `audio.` plus the Asset ID name rule (kebab-case, M04 §3). */
const AUDIO_ID_PATTERN = /^audio\.[a-z0-9]+(-[a-z0-9]+)*$/;
/** Asset IDs are at most 96 characters (M04 §3). */
const MAX_ASSET_ID_LENGTH = 96;

const ROLE_SET: ReadonlySet<string> = new Set(FEEL_ROLES);

/** Parses without throwing; null when `ref` is not a Sound Reference. */
export function tryParseSoundRef(ref: string): ParsedSoundRef | null {
  if (typeof ref !== "string") return null;
  if (ref.startsWith("sfx.")) {
    const preset = ref.slice(4);
    return SFX_NAME_PATTERN.test(preset) ? { kind: "sfx", preset } : null;
  }
  if (ref.startsWith("feel.")) {
    const role = ref.slice(5);
    return ROLE_SET.has(role) ? { kind: "feel", role: role as FeelRole } : null;
  }
  if (ref.length <= MAX_ASSET_ID_LENGTH && AUDIO_ID_PATTERN.test(ref)) {
    return { kind: "asset", id: ref };
  }
  return null;
}

/**
 * Parses a Sound Reference; throws TAE9802 (the message names the three forms) when `ref` is none.
 * `site` names the caller in the error (default `"parseSoundRef"`).
 */
export function parseSoundRef(ref: SoundRef, site = "parseSoundRef"): ParsedSoundRef {
  const parsed = tryParseSoundRef(ref);
  if (parsed === null) throw audioErrors.notASoundReference({ ref: String(ref), site });
  return parsed;
}

/** True when `ref` parses as a Sound Reference. */
export function isSoundRef(ref: string): boolean {
  return tryParseSoundRef(ref) !== null;
}
