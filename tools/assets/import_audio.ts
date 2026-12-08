/**
 * The audio import (AST-05, M14 §4.3): `.ogg`, `.mp3` and `.wav` sources with the same folder and
 * stem form one `audio` Asset. The first by preference (OGG, MP3, WAV) is the entry's `file`, the
 * others are `alternates`; each is copied byte for byte to `imported/<asset-id>.<ext>`. Headers give
 * the meta (TAE7111 unreadable, TAE7112 more than two channels); alternates whose durations differ by
 * more than 50 ms warn (TAE7113). Sidecar settings are checked in `sidecars.ts` (TAE7114).
 *
 * Since M18 (AST-18, §11, Asset Manifest v5): the `meta` and every alternate record
 * `bitrateKbps = round(size × 8 / durationS / 1000)` of their own file, so the audio loader can
 * play the lowest-bitrate file on the `low` Quality Preset ({@link audioBitrateKbps}).
 *
 * @module
 */

import {
  ASSET_EXTENSIONS,
  type AssetManifestEntry,
  type AudioAlternate,
  type AudioImportSettings,
  type AudioMeta,
} from "@toyart/assets";
import type { ToyArtError } from "@toyart/core";
import { audioImportErrors } from "../../packages/assets/src/audio_import_errors.ts";
import { AudioHeaderError, type AudioHeaderInfo, readAudioHeader } from "./audio_headers.ts";
import { IMPORTED_DIR, sha256 } from "./content_files.ts";

/** Largest duration difference between alternates before TAE7113 (s). */
export const ALTERNATE_DURATION_TOLERANCE_S = 0.05;

/** Audio source extensions in preference order (OGG, MP3, WAV). */
const PREFERENCE: readonly string[] = ASSET_EXTENSIONS.audio;

/** The sources of one audio Asset. */
export interface AudioSourceGroup {
  /** "source/audio/squeak": folder and stem, without extension. */
  readonly stemPath: string;
  /** The sources in preference order: `[file, ...alternates]`. */
  readonly files: readonly string[];
}

/** The lower-case audio extension of `file` (".ogg"), or "" when it is not an audio source. */
export function audioExtensionOf(file: string): string {
  const name = file.toLowerCase();
  return PREFERENCE.find((extension) => name.endsWith(extension)) ?? "";
}

/** Groups audio source files by folder and stem; groups and their files in a stable order. */
export function groupAudioSources(files: readonly string[]): AudioSourceGroup[] {
  const groups = new Map<string, string[]>();
  for (const file of files) {
    const extension = audioExtensionOf(file);
    if (extension === "") continue;
    const stemPath = file.slice(0, -extension.length);
    groups.set(stemPath, [...(groups.get(stemPath) ?? []), file]);
  }
  const rank = (file: string) => PREFERENCE.indexOf(audioExtensionOf(file));
  return [...groups.keys()].sort().map((stemPath) => ({
    stemPath,
    files: [...groups.get(stemPath)!].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1)),
  }));
}

/**
 * The sidecar names an audio Asset accepts, in lookup order: after its `file`
 * ("squeak.ogg.asset.json", also the name a first import creates), after the stem
 * ("squeak.asset.json"), then after each alternate.
 */
export function audioSidecarCandidates(group: AudioSourceGroup): string[] {
  const [first, ...rest] = group.files;
  return [
    `${first}.asset.json`,
    `${group.stemPath}.asset.json`,
    ...rest.map((file) => `${file}.asset.json`),
  ];
}

/** Durations are written with microsecond precision, so manifests stay readable and stable. */
function roundDuration(seconds: number): number {
  return Math.round(seconds * 1e6) / 1e6;
}

/**
 * The average bitrate of an audio file in kbit/s: `round(size × 8 / durationS / 1000)`; undefined
 * for a file without a positive duration (the bitrate is then unknown and left out).
 */
export function audioBitrateKbps(size: number, durationS: number): number | undefined {
  if (!(durationS > 0)) return undefined;
  return Math.round((size * 8) / durationS / 1000);
}

/** `{ bitrateKbps }` when the bitrate is known, else `{}` (spread into meta and alternates). */
function bitrateField(size: number, durationS: number): { bitrateKbps?: number } {
  const bitrateKbps = audioBitrateKbps(size, durationS);
  return bitrateKbps === undefined ? {} : { bitrateKbps };
}

/** What {@link importAudio} needs. */
export interface AudioImportInput {
  readonly id: string;
  readonly group: AudioSourceGroup;
  /** Bytes of every file of the group. */
  readonly bytesOf: ReadonlyMap<string, Uint8Array>;
  /** The sidecar's `import.audio` (already checked), or undefined. */
  readonly settings: AudioImportSettings | undefined;
}

/** What {@link importAudio} produces: the entry and the copies to write, or the errors. */
export interface AudioImportResult {
  readonly entry: AssetManifestEntry | null;
  readonly writes: readonly { readonly file: string; readonly bytes: Uint8Array }[];
  readonly warnings: readonly ToyArtError[];
  readonly errors: readonly ToyArtError[];
}

/** The header of one source (TAE7111, TAE7112 into `errors`), or null. */
function readHeader(
  file: string,
  bytes: Uint8Array,
  errors: ToyArtError[],
): AudioHeaderInfo | null {
  let header: AudioHeaderInfo;
  try {
    header = readAudioHeader(bytes, audioExtensionOf(file));
  } catch (error) {
    if (!(error instanceof AudioHeaderError)) throw error;
    errors.push(audioImportErrors.unreadableAudioFile({ file, reason: error.message }));
    return null;
  }
  if (header.channels > 2) {
    errors.push(audioImportErrors.tooManyAudioChannels({ file, channels: header.channels }));
    return null;
  }
  return header;
}

/** Imports one audio Asset: copies, hashes, header meta and alternates. */
export async function importAudio(input: AudioImportInput): Promise<AudioImportResult> {
  const errors: ToyArtError[] = [];
  const warnings: ToyArtError[] = [];
  const outputs: {
    readonly file: string;
    readonly bytes: Uint8Array;
    readonly header: AudioHeaderInfo | null;
  }[] = [];
  for (const source of input.group.files) {
    const bytes = input.bytesOf.get(source)!;
    outputs.push({
      file: `${IMPORTED_DIR}/${input.id}${audioExtensionOf(source)}`,
      bytes,
      header: readHeader(source, bytes, errors),
    });
  }
  if (errors.length > 0) return { entry: null, writes: [], warnings, errors };
  const [main, ...rest] = outputs;
  const header = main.header!;
  const alternates: AudioAlternate[] = [];
  for (const [index, output] of rest.entries()) {
    const alternateS = output.header!.durationS;
    if (Math.abs(alternateS - header.durationS) > ALTERNATE_DURATION_TOLERANCE_S) {
      warnings.push(audioImportErrors.audioAlternateDurationMismatch({
        id: input.id,
        file: input.group.files[0],
        durationS: header.durationS,
        alternate: input.group.files[index + 1],
        alternateS,
      }));
    }
    alternates.push({
      file: output.file,
      hash: await sha256(output.bytes),
      size: output.bytes.length,
      mime: output.header!.mime,
      ...bitrateField(output.bytes.length, alternateS),
    });
  }
  const meta: AudioMeta = {
    mime: header.mime,
    durationS: roundDuration(header.durationS),
    sampleRate: header.sampleRate,
    channels: header.channels as 1 | 2,
    ...bitrateField(main.bytes.length, header.durationS),
  };
  const sourceHash = await sha256(main.bytes);
  const entry: AssetManifestEntry = {
    type: "audio",
    file: main.file,
    hash: sourceHash,
    size: main.bytes.length,
    deps: [],
    ...(alternates.length > 0 ? { alternates } : {}),
    ...(input.settings === undefined ? {} : { import: { audio: input.settings } }),
    source: { file: input.group.files[0], hash: sourceHash },
    meta,
  };
  return {
    entry,
    writes: outputs.map(({ file, bytes }) => ({ file, bytes })),
    warnings,
    errors,
  };
}
