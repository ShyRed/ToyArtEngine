/**
 * The value of an `audio` Asset and the manifest fields it is made from (M14 contract §4.2, §4.4,
 * ADR 0094). The manifest types mirror `@toyart/assets`' audio entry additions exactly, so a
 * manifest entry of that package is assignable to {@link AudioManifestEntryLike}.
 *
 * @module
 */

/** The encodings the importer accepts. */
export type AudioMime = "audio/ogg" | "audio/mpeg" | "audio/wav";

/** Read from the file headers by the importer. */
export interface AudioMeta {
  readonly mime: AudioMime;
  readonly durationS: number;
  readonly sampleRate: number;
  readonly channels: 1 | 2;
}

/** Hand-written in the sidecar's `import.audio`; copied to the manifest. All optional. */
export interface AudioImportSettings {
  /** Default "sfx". */
  readonly bus?: "music" | "sfx" | "ui" | "ambience" | "voice";
  /** Default false (music: true). */
  readonly loop?: boolean;
  readonly loopStartS?: number;
  readonly loopEndS?: number;
  /** 20..300. */
  readonly bpm?: number;
  /** Default 4. */
  readonly beatsPerBar?: number;
  /** Used when loopStartS is absent and bpm is set. */
  readonly loopStartBar?: number;
  readonly loopEndBar?: number;
  /** -60..12, default 0. */
  readonly volumeDb?: number;
  /** Fraction 0..0.5, default 0. */
  readonly pitchJitter?: number;
  /** 0..12, default 0. */
  readonly volumeJitterDb?: number;
  /** 1..32, default DEFAULT_SOUND_MAX_VOICES (8). */
  readonly maxVoices?: number;
  /** 0..255, default by bus. */
  readonly priority?: number;
  /** Caption String Table key. */
  readonly caption?: string;
  /** Speaker String Table key (speech). */
  readonly speaker?: string;
  /** Default: "speech" on bus voice, else "sound". */
  readonly captionKind?: "speech" | "sound";
}

/** Another encoding of the same sound (same directory and stem). */
export interface AudioAlternate {
  /** Imported file, like the entry's `file`. */
  readonly file: string;
  readonly hash: string;
  readonly size: number;
  readonly mime: AudioMime;
}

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

/**
 * The manifest entry fields the audio loader reads, structurally (fields typed loosely so the
 * assets package's `AssetManifestEntry` is assignable before and after it gains audio fields).
 */
export interface AudioManifestEntryLike {
  readonly file: string;
  readonly alternates?: readonly { readonly file: string; readonly mime?: string }[];
  readonly meta?: unknown;
  readonly import?: unknown;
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
export function audioSettingsOf(entry: AudioManifestEntryLike): AudioImportSettings {
  const settings = isRecord(entry.import) ? entry.import.audio : undefined;
  return isRecord(settings) ? settings as AudioImportSettings : {};
}

/** The entry's audio metadata, or null when the entry has none (or another type's). */
export function audioMetaOf(entry: AudioManifestEntryLike): AudioMeta | null {
  const meta = entry.meta;
  return isRecord(meta) && typeof meta.durationS === "number" && typeof meta.mime === "string"
    ? meta as unknown as AudioMeta
    : null;
}
