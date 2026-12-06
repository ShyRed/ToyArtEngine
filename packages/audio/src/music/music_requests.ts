/**
 * Music requests (M15 contract §9.1, §9.2): what `game.audio.music` and Music Zones ask for, and
 * how a score, style or MIDI request becomes a playable Music Score. Unknown names log TAE9810
 * (warn) and resolve to null, so nothing changes.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import type { MusicScore, MusicSong, SongOverrides } from "@toyart/procgen";
import type {
  MidiPlayOptions,
  MusicPlayOptions,
  MusicPrepareTarget,
  MusicScoreOptions,
  MusicStyleOptions,
} from "../audio_api.ts";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";
import type { SoundRef } from "../audio_types.ts";
import type { MidiScores } from "./midi_scores.ts";
import type { MusicLibrary } from "./music_library.ts";
import { logCaught } from "../log_caught.ts";

/** The style `playStyle()` uses when neither the call nor the Audio Feel names one. */
export const DEFAULT_MUSIC_STYLE = "cozy-village";

/** A request that plays a Music Score. */
export type ScoreRequest =
  | {
    readonly kind: "score";
    readonly score: MusicScore | string;
    readonly options: MusicScoreOptions;
  }
  | { readonly kind: "style"; readonly style?: string; readonly options: MusicStyleOptions }
  | {
    readonly kind: "midi";
    readonly midi: string | Uint8Array;
    readonly options: MidiPlayOptions;
  };

/** Any music request (the Game's last one is replayed when the Listener leaves every Music Zone). */
export type MusicRequest =
  | ScoreRequest
  | { readonly kind: "track"; readonly track: SoundRef; readonly options: MusicPlayOptions }
  | { readonly kind: "stop"; readonly options: { readonly fadeS?: number } };

/** A resolved score request. */
export interface ResolvedScore {
  readonly score: MusicScore;
  /** A song of the style already playing: it continues the clock on the next bar, no crossfade. */
  readonly continuation: boolean;
}

/** What `prepare(target)` asks for, as a request. */
export function prepareRequest(target: MusicPrepareTarget): ScoreRequest {
  if (typeof target === "string" || "sections" in target) {
    return { kind: "score", score: target, options: {} };
  }
  return { kind: "style", style: target.style, options: target.options ?? {} };
}

/** True when `score` is a song generated from the style named `style`. */
export function isSongOf(score: MusicScore, style: string): score is MusicSong {
  return (score as Partial<MusicSong>).style === style;
}

/** What the resolver reads from the runtime. */
export interface ScoreResolverDeps {
  readonly library: MusicLibrary;
  readonly midi: MidiScores;
  readonly log: Logger;
  /** The resolved Audio Feel's `musicStyle`, if any. */
  feelStyle(): string | null;
  /** The score of the current run, if any. */
  currentScore(): MusicScore | null;
}

/** Turns score, style and MIDI requests into scores. */
export class ScoreResolver {
  readonly #deps: ScoreResolverDeps;

  constructor(deps: ScoreResolverDeps) {
    this.#deps = deps;
  }

  /** The request's score, or null (unknown name, invalid data or a MIDI error; all logged). */
  async resolve(request: ScoreRequest): Promise<ResolvedScore | null> {
    if (request.kind === "midi") {
      const midi = this.#deps.midi;
      const score = typeof request.midi === "string"
        ? await midi.fromAsset(request.midi, request.options)
        : midi.fromBytes(request.midi, request.options);
      if (score === null) return null;
      // MIDI scores obey the same §3.2 limits as any other score.
      await this.#deps.library.ready;
      return this.#score(score);
    }
    await this.#deps.library.ready;
    if (request.kind === "score") return this.#score(request.score);
    return this.#style(request.style, request.options);
  }

  #score(score: MusicScore | string): ResolvedScore | null {
    const { library, log } = this.#deps;
    if (typeof score === "string") {
      const defined = library.score(score);
      if (defined === null) {
        log.warn(audioRuntimeErrors.unknownMusic({
          kind: "Music Score",
          name: score,
          candidates: library.scoreNames(),
        }));
        return null;
      }
      return { score: defined, continuation: false };
    }
    try {
      return { score: library.validateScore(score), continuation: false };
    } catch (error) {
      logCaught(log, error);
      return null;
    }
  }

  #style(name: string | undefined, options: MusicStyleOptions): ResolvedScore | null {
    const { library, log } = this.#deps;
    const styleName = name ?? this.#deps.feelStyle() ?? DEFAULT_MUSIC_STYLE;
    const style = library.style(styleName);
    if (style === null) {
      log.warn(audioRuntimeErrors.unknownMusic({
        kind: "Music Style",
        name: styleName,
        candidates: library.styleNames(),
      }));
      return null;
    }
    // A new area of the style that plays keeps its groove: same tempo, key and scale.
    const current = this.#deps.currentScore();
    const continuation = current !== null && isSongOf(current, styleName);
    const overrides: SongOverrides | undefined = continuation
      ? { bpm: current.bpm, key: current.key, scale: current.scale }
      : undefined;
    try {
      const seed = options.seed ??
        library.musicAreaSeed(options.worldSeed ?? 0, options.area ?? "default");
      return { score: library.generateSong(style, seed, overrides), continuation };
    } catch (error) {
      logCaught(log, error);
      return null;
    }
  }
}
