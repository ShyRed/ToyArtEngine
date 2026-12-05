/**
 * The value of an `audio` Asset and the helpers that read it from a manifest entry (M14 contract
 * §4.4, ADR 0094). The manifest types (`AudioMime`, `AudioMeta`, `AudioImportSettings`,
 * `AudioAlternate`) belong to `@toyart/assets` (§4.2) and are re-exported here.
 *
 * @module
 */

import type {
  AssetManifestEntry,
  AudioAlternate,
  AudioImportSettings,
  AudioMeta,
  AudioMime,
} from "@toyart/assets";

export type { AudioAlternate, AudioImportSettings, AudioMeta, AudioMime };

/** An `audio` Asset's value: the chosen encoding's bytes plus metadata (ADR 0094). */
export interface AudioClip {
  /** The Asset ID. */
  readonly id: string;
  /** Encoded bytes of the chosen file; the runtime decodes them on first use, once. */
  readonly bytes: ArrayBuffer;
  readonly mime: AudioMime;
  readonly meta: AudioMeta | null;
  readonly settings: AudioImportSettings;
}

const MIMES: Readonly<Record<string, AudioMime>> = {
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};

/** The MIME type of an imported file by its extension (`audio/ogg` when unknown). */
export function audioMimeOf(file: string): AudioMime {
  const dot = file.lastIndexOf(".");
  return MIMES[file.slice(dot).toLowerCase()] ?? "audio/ogg";
}

/** True for a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The entry's `import.audio` settings (empty when absent). */
export function audioSettingsOf(entry: AssetManifestEntry): AudioImportSettings {
  const block: unknown = entry.import;
  const settings = isRecord(block) ? block.audio : undefined;
  return isRecord(settings) ? settings as AudioImportSettings : {};
}

/** The entry's audio metadata, or null when the entry has none (or another type's). */
export function audioMetaOf(entry: AssetManifestEntry): AudioMeta | null {
  const meta: unknown = entry.meta;
  return isRecord(meta) && typeof meta.durationS === "number" && typeof meta.mime === "string"
    ? meta as unknown as AudioMeta
    : null;
}
