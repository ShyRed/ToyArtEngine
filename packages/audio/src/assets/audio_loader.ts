/**
 * The `audio` asset loader (AST-05, M14 contract §4.4, ADR 0094): picks the first encoding the
 * browser can play, keeps its encoded bytes and never decodes (the lazy runtime decodes on first
 * use). Eager and headless-safe.
 *
 * The loader is declared structurally: it is assignable to `@toyart/assets`' `AssetLoader<AudioClip>`
 * once that package knows the `audio` type and the `selectFile` hook.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import {
  type AudioClip,
  type AudioManifestEntryLike,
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
}

/** The `audio` Asset loader: `AssetLoader<AudioClip>` with the `selectFile` hook. */
export interface AudioAssetLoader {
  readonly type: "audio";
  /** Which file of `entry` to fetch: `file` or the first playable alternate's file. */
  selectFile(entry: AudioManifestEntryLike): string;
  load(
    entry: AudioManifestEntryLike,
    bytes: ArrayBuffer,
    ctx: { readonly id: string; readonly log?: Logger },
  ): Promise<{ readonly value: AudioClip; readonly gpuBytes: number }>;
  /** Drops the clip's decoded buffer from every runtime decode cache (see {@link onClipDisposed}). */
  dispose(value: AudioClip): void;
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

/** The candidate files of an entry in preference order, each with its MIME type. */
function candidates(entry: AudioManifestEntryLike): { file: string; mime: AudioMime }[] {
  const meta = audioMetaOf(entry);
  const list = [{ file: entry.file, mime: meta?.mime ?? audioMimeOf(entry.file) }];
  for (const alternate of entry.alternates ?? []) {
    const mime = alternate.mime as AudioMime | undefined;
    list.push({ file: alternate.file, mime: mime ?? audioMimeOf(alternate.file) });
  }
  return list;
}

/**
 * Creates the `audio` Asset loader. `selectFile` returns the first of `[file, ...alternates]` whose
 * `canPlayType` is non-empty, else `file`; `load` wraps the fetched bytes in an {@link AudioClip}
 * (`gpuBytes` 0); `dispose` notifies {@link onClipDisposed} listeners.
 */
export function createAudioLoader(options: AudioLoaderOptions = {}): AudioAssetLoader {
  let canPlayType = options.canPlayType ?? null;
  const playable = (mime: string): boolean => {
    canPlayType ??= defaultCanPlayType();
    return canPlayType(mime) !== "";
  };
  const select = (entry: AudioManifestEntryLike): { file: string; mime: AudioMime } => {
    const list = candidates(entry);
    return list.find((candidate) => playable(candidate.mime)) ?? list[0];
  };
  return {
    type: "audio",
    selectFile: (entry) => select(entry).file,
    load(entry, bytes, ctx) {
      const value: AudioClip = {
        id: ctx.id,
        bytes,
        mime: select(entry).mime,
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
