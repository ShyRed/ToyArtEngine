/**
 * The `audio` asset loader (AST-05, M14 contract §4.4, ADR 0094): picks the first encoding the
 * browser can play, keeps its encoded bytes and never decodes (the lazy runtime decodes on first
 * use). Eager and headless-safe.
 *
 * The loader is an `@toyart/assets` `AssetLoader<AudioClip>` whose `selectFile` hook is always set.
 *
 * Since M18 (AST-18, §11): on the `low` Quality Preset ({@link AudioAssetLoader.setQuality}) the
 * loader picks, among the playable files, the one with the lowest known `bitrateKbps` (Asset
 * Manifest v5); other levels keep the preference order. The level is read when a file is chosen,
 * so a Quality switch affects clips loaded afterwards.
 *
 * @module
 */

import type { AssetLoader, AssetManifestEntry } from "@toyart/assets";
import type { AudioQualityLevel } from "../runtime/runtime_handle.ts";
import {
  type AudioClip,
  audioMetaOf,
  type AudioMime,
  audioMimeOf,
  audioSettingsOf,
} from "./audio_clip.ts";

/** Answers whether the browser can play a MIME type (`HTMLMediaElement.canPlayType`). */
export type CanPlayType = (mime: string) => "" | "maybe" | "probably";

/** Options of {@link createAudioLoader}. */
export interface AudioLoaderOptions {
  /** Default: `canPlayType` of a detached `<audio>` element; headless: () => "". */
  readonly canPlayType?: CanPlayType;
  /** The Quality Preset to start with (see {@link AudioAssetLoader.setQuality}). Default "high". */
  readonly quality?: AudioQualityLevel;
}

/** The `audio` Asset loader: `AssetLoader<AudioClip>` with the `selectFile` hook always set. */
export interface AudioAssetLoader extends AssetLoader<AudioClip> {
  readonly type: "audio";
  /**
   * Which file of `entry` to fetch: `file` or the first playable alternate's file; on `low` the
   * playable file with the lowest known bitrate.
   */
  selectFile(entry: AssetManifestEntry): string;
  /**
   * Since M18 (§11): the current Quality Preset. The engine's audio Quality glue calls it with the
   * renderer's Quality at start and on every switch (`QualityGlue` in `@toyart/engine`); `low`
   * prefers the lowest-bitrate playable file for clips loaded afterwards.
   */
  setQuality(level: AudioQualityLevel): void;
}

/** One file an audio entry can be loaded from. */
export interface AudioCandidate {
  readonly file: string;
  readonly mime: AudioMime;
  /** kbit/s from the manifest (v5); undefined = unknown. */
  readonly bitrateKbps: number | undefined;
}

const disposeListeners = new Set<(clip: AudioClip) => void>();

/**
 * Calls `listener` whenever an audio loader disposes a clip (the runtime's decode cache drops its
 * buffer). Returns the unsubscribe function.
 */
export function onClipDisposed(listener: (clip: AudioClip) => void): () => void {
  disposeListeners.add(listener);
  return () => disposeListeners.delete(listener);
}

/** The default `canPlayType`: a detached `<audio>` element, or "" without a DOM. */
export function defaultCanPlayType(): CanPlayType {
  const doc = (globalThis as { document?: Document }).document;
  if (doc === undefined || typeof doc.createElement !== "function") return () => "";
  const element = doc.createElement("audio");
  if (typeof element.canPlayType !== "function") return () => "";
  return (mime) => element.canPlayType(mime) as "" | "maybe" | "probably";
}

/** The candidate files of an entry in preference order, each with its MIME type and bitrate. */
export function audioCandidates(entry: AssetManifestEntry): AudioCandidate[] {
  const meta = audioMetaOf(entry);
  const list: AudioCandidate[] = [{
    file: entry.file,
    mime: meta?.mime ?? audioMimeOf(entry.file),
    bitrateKbps: meta?.bitrateKbps,
  }];
  for (const alternate of entry.alternates ?? []) {
    list.push({
      file: alternate.file,
      mime: alternate.mime ?? audioMimeOf(alternate.file),
      bitrateKbps: alternate.bitrateKbps,
    });
  }
  return list;
}

/**
 * The candidate to load: the first playable one in preference order; with `lowestBitrate` (the
 * `low` Quality Preset) the playable one with the lowest known bitrate (ties keep the preference
 * order; a candidate of unknown bitrate wins only when no playable one has a known bitrate). No
 * playable candidate: the entry's `file`.
 */
export function pickAudioCandidate(
  list: readonly AudioCandidate[],
  playable: (mime: string) => boolean,
  lowestBitrate: boolean,
): AudioCandidate {
  let picked: AudioCandidate | undefined;
  for (const candidate of list) {
    if (!playable(candidate.mime)) continue;
    if (picked === undefined) {
      picked = candidate;
      if (!lowestBitrate) break;
      continue;
    }
    const bitrate = candidate.bitrateKbps;
    if (bitrate === undefined) continue;
    if (picked.bitrateKbps === undefined || bitrate < picked.bitrateKbps) picked = candidate;
  }
  return picked ?? list[0];
}

/**
 * Creates the `audio` Asset loader. `selectFile` returns the first of `[file, ...alternates]` whose
 * `canPlayType` is non-empty (on `low`: the playable one with the lowest known bitrate), else
 * `file`; `load` wraps the fetched bytes in an {@link AudioClip} (`gpuBytes` 0); `dispose`
 * notifies {@link onClipDisposed} listeners.
 */
export function createAudioLoader(options: AudioLoaderOptions = {}): AudioAssetLoader {
  let canPlayType = options.canPlayType ?? null;
  let quality: AudioQualityLevel = options.quality ?? "high";
  const playable = (mime: string): boolean => {
    canPlayType ??= defaultCanPlayType();
    return canPlayType(mime) !== "";
  };
  // The candidate selectFile chose per entry, so load reports the MIME type of the bytes fetched
  // even when the Quality changed in between.
  const chosen = new WeakMap<AssetManifestEntry, AudioCandidate>();
  const select = (entry: AssetManifestEntry): AudioCandidate => {
    const candidate = pickAudioCandidate(audioCandidates(entry), playable, quality === "low");
    chosen.set(entry, candidate);
    return candidate;
  };
  return {
    type: "audio",
    selectFile: (entry) => select(entry).file,
    setQuality(level) {
      quality = level;
    },
    load(entry, bytes, ctx) {
      const value: AudioClip = {
        id: ctx.id,
        bytes,
        mime: (chosen.get(entry) ?? select(entry)).mime,
        meta: audioMetaOf(entry),
        settings: audioSettingsOf(entry),
      };
      return Promise.resolve({ value, gpuBytes: 0 });
    },
    dispose(value) {
      for (const listener of disposeListeners) listener(value);
    },
  };
}
