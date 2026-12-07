/**
 * Audio Assets in the manifest (AST-05, M14 §4.2): the alternate encodings, the metadata the
 * importer reads from file headers and the playback settings written by hand in a sidecar's
 * `import.audio`; their field schemas and the rules core `Fields` cannot express.
 *
 * Internal module (the types are re-exported from `mod.ts`).
 *
 * @module
 */

import { field, type ValidationProblem } from "@toyart/core";

/** The MIME type of an imported audio file. */
export type AudioMime = "audio/ogg" | "audio/mpeg" | "audio/wav";

/** Every {@link AudioMime}, in the importer's preference order (OGG, MP3, WAV). */
export const AUDIO_MIMES: readonly AudioMime[] = Object.freeze([
  "audio/ogg",
  "audio/mpeg",
  "audio/wav",
]);

/** Another encoding of the same audio Asset (`alternates` of the manifest entry). */
export interface AudioAlternate {
  /** Imported file, like the entry's `file`. */
  readonly file: string;
  /** "sha256-" + 64 lower-case hex of the file bytes. */
  readonly hash: string;
  readonly size: number;
  readonly mime: AudioMime;
  /** round(size × 8 / durationS / 1000); absent = unknown (Asset Manifest v5, M18 §11). */
  readonly bitrateKbps?: number;
}

/** Read from the file headers by the importer (the entry's `file`). */
export interface AudioMeta {
  readonly mime: AudioMime;
  readonly durationS: number;
  readonly sampleRate: number;
  readonly channels: 1 | 2;
  /** round(size × 8 / durationS / 1000); absent = unknown (Asset Manifest v5, M18 §11). */
  readonly bitrateKbps?: number;
}

/** The Buses an audio Asset may name in `import.audio.bus`. */
export type AudioImportBus = "music" | "sfx" | "ui" | "ambience" | "voice";

/** Hand-written in the sidecar's `import.audio`; copied to the manifest. All optional. */
export interface AudioImportSettings {
  /** Default "sfx". */
  readonly bus?: AudioImportBus;
  /** Default false (music: true). */
  readonly loop?: boolean;
  /** s; must be below `loopEndS` when both are set. */
  readonly loopStartS?: number;
  /** s. */
  readonly loopEndS?: number;
  /** 20..300. */
  readonly bpm?: number;
  /** Default 4. */
  readonly beatsPerBar?: number;
  /** Used when `loopStartS` is absent and `bpm` is set. */
  readonly loopStartBar?: number;
  /** Used when `loopEndS` is absent and `bpm` is set. */
  readonly loopEndBar?: number;
  /** -60..12, default 0. */
  readonly volumeDb?: number;
  /** Fraction 0..0.5, default 0. */
  readonly pitchJitter?: number;
  /** 0..12, default 0. */
  readonly volumeJitterDb?: number;
  /** 1..32, default DEFAULT_SOUND_MAX_VOICES (8). */
  readonly maxVoices?: number;
  /** 0..255, default by Bus. */
  readonly priority?: number;
  /** String Table key of the Caption. */
  readonly caption?: string;
  /** String Table key of the speaker (speech). */
  readonly speaker?: string;
  /** Default: "speech" on Bus voice, else "sound". */
  readonly captionKind?: "speech" | "sound";
}

/** Longest String Table key in `caption` and `speaker`. */
const MAX_KEY_LENGTH = 128;

/** Internal: the field schema of `import.audio` (every key optional; ranges per §4.2). */
export function audioImportSettingsField() {
  return field.object({
    bus: field.optional(
      field.enum(["music", "sfx", "ui", "ambience", "voice"], {
        default: "sfx",
        doc: "The Bus the sound plays on.",
      }),
    ),
    loop: field.optional(field.boolean({ doc: "Loop the sound (music default: true)." })),
    loopStartS: field.optional(field.number({ min: 0, unit: "s", doc: "Loop start." })),
    loopEndS: field.optional(field.number({ min: 0, unit: "s", doc: "Loop end." })),
    bpm: field.optional(
      field.number({ default: 120, min: 20, max: 300, doc: "Tempo in beats per minute." }),
    ),
    beatsPerBar: field.optional(
      field.integer({ default: 4, min: 1, max: 32, doc: "Beats per bar (default 4)." }),
    ),
    loopStartBar: field.optional(
      field.number({ min: 0, doc: "Loop start in bars (when loopStartS is absent)." }),
    ),
    loopEndBar: field.optional(
      field.number({ min: 0, doc: "Loop end in bars (when loopEndS is absent)." }),
    ),
    volumeDb: field.optional(
      field.number({ min: -60, max: 12, doc: "Volume trim in dB (default 0)." }),
    ),
    pitchJitter: field.optional(
      field.number({ min: 0, max: 0.5, doc: "Random pitch variation per play (fraction)." }),
    ),
    volumeJitterDb: field.optional(
      field.number({ min: 0, max: 12, doc: "Random volume variation per play (dB)." }),
    ),
    maxVoices: field.optional(
      field.integer({ default: 8, min: 1, max: 32, doc: "Voices of this sound at once." }),
    ),
    priority: field.optional(
      field.integer({ min: 0, max: 255, doc: "Voice priority (default by Bus)." }),
    ),
    caption: field.optional(
      field.string({ maxLength: MAX_KEY_LENGTH, doc: "String Table key of the Caption." }),
    ),
    speaker: field.optional(
      field.string({ maxLength: MAX_KEY_LENGTH, doc: "String Table key of the speaker." }),
    ),
    captionKind: field.optional(
      field.enum(["speech", "sound"], { doc: "Speech or sound Caption (default by Bus)." }),
    ),
  }, { doc: "Audio playback settings (AudioImportSettings)." });
}

/** Internal: the field schema of one `alternates` item. */
export function audioAlternateField() {
  return field.object({
    file: field.string({ maxLength: 512, doc: "Imported file of this encoding." }),
    hash: field.string({ maxLength: 71, doc: '"sha256-" + 64 lower-case hex of the file bytes.' }),
    size: field.integer({ min: 0, doc: "File size in bytes." }),
    mime: field.enum(AUDIO_MIMES as readonly [AudioMime, ...AudioMime[]]),
    bitrateKbps: field.optional(
      field.number({ min: 0, doc: "Bitrate in kbit/s (absent = unknown; Asset Manifest v5)." }),
    ),
  }, { doc: "Another encoding of the same audio Asset." });
}

/** Ranges of the numeric settings (checked here too, for values that never passed core Fields). */
const NUMBER_RANGES: Readonly<Record<string, readonly [number, number, boolean]>> = {
  loopStartS: [0, Infinity, false],
  loopEndS: [0, Infinity, false],
  bpm: [20, 300, false],
  beatsPerBar: [1, 32, true],
  loopStartBar: [0, Infinity, false],
  loopEndBar: [0, Infinity, false],
  volumeDb: [-60, 12, false],
  pitchJitter: [0, 0.5, false],
  volumeJitterDb: [0, 12, false],
  maxVoices: [1, 32, true],
  priority: [0, 255, true],
};

/** Allowed values of the enum settings. */
const ENUM_VALUES: Readonly<Record<string, readonly string[]>> = {
  bus: ["music", "sfx", "ui", "ambience", "voice"],
  captionKind: ["speech", "sound"],
};

/** Keys whose value is a String Table key. */
const STRING_KEYS: readonly string[] = ["caption", "speaker"];

/** Every key of {@link AudioImportSettings}. */
export const AUDIO_IMPORT_KEYS: readonly string[] = Object.freeze([
  ...Object.keys(ENUM_VALUES),
  "loop",
  ...Object.keys(NUMBER_RANGES),
  ...STRING_KEYS,
]);

/** Problems of one setting's value by its key's kind. */
function valueProblem(key: string, value: unknown): string | null {
  const range = NUMBER_RANGES[key];
  if (range !== undefined) {
    const [min, max, integer] = range;
    if (typeof value !== "number" || !Number.isFinite(value)) return "expected a finite number";
    if (integer && !Number.isInteger(value)) return "expected an integer";
    if (value < min || value > max) {
      return max === Infinity ? `expected >= ${min}` : `expected ${min}..${max}`;
    }
    return null;
  }
  const values = ENUM_VALUES[key];
  if (values !== undefined) {
    return values.includes(value as string) ? null : `expected one of ${values.join(", ")}`;
  }
  if (key === "loop") return typeof value === "boolean" ? null : "expected true or false";
  if (STRING_KEYS.includes(key)) {
    return typeof value === "string" && value.length > 0 && value.length <= MAX_KEY_LENGTH
      ? null
      : `expected a String Table key (1..${MAX_KEY_LENGTH} characters)`;
  }
  return `not an audio import setting (${AUDIO_IMPORT_KEYS.join(", ")})`;
}

/**
 * Every problem of an `import.audio` value at `path`: unknown keys, wrong types and ranges, and the
 * rules between keys (loop end after loop start, bar positions need `bpm`). [] when it is valid.
 */
export function audioImportSettingsProblems(value: unknown, path: string): ValidationProblem[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return [{ path, message: "expected an object of audio import settings" }];
  }
  const settings = value as Readonly<Record<string, unknown>>;
  const problems: ValidationProblem[] = [];
  for (const key of Object.keys(settings)) {
    const message = valueProblem(key, settings[key]);
    if (message !== null) problems.push({ path: `${path}.${key}`, message });
  }
  if (problems.length > 0) return problems;
  const typed = settings as AudioImportSettings;
  if (
    typed.loopStartS !== undefined && typed.loopEndS !== undefined &&
    typed.loopEndS <= typed.loopStartS
  ) {
    problems.push({ path: `${path}.loopEndS`, message: "must be greater than loopStartS" });
  }
  if (
    typed.loopStartBar !== undefined && typed.loopEndBar !== undefined &&
    typed.loopEndBar <= typed.loopStartBar
  ) {
    problems.push({ path: `${path}.loopEndBar`, message: "must be greater than loopStartBar" });
  }
  for (const key of ["loopStartBar", "loopEndBar"] as const) {
    if (typed[key] !== undefined && typed.bpm === undefined) {
      problems.push({ path: `${path}.${key}`, message: "needs bpm" });
    }
  }
  return problems;
}
