/**
 * Request routing of the runtime's music object (M15 contract §9.2): a track, stop, score, style or
 * MIDI request is performed at once or resolved and prepared (notes rendered, stems decoded) and
 * then started; a newer request replaces one still resolving. Also re-renders the current score's
 * notes after a Toy Instrument it uses was redefined.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import type { MusicScore } from "@toyart/procgen";
import type { MusicPrepareTarget } from "../audio_api.ts";
import type { Conductor } from "./conductor.ts";
import { fadeSeconds, type MusicPlayer } from "./music_player.ts";
import { type MusicRequest, prepareRequest, type ScoreResolver } from "./music_requests.ts";
import type { NoteBank } from "./note_bank.ts";
import type { ScoreStarts } from "./score_starts.ts";

/** What the runner performs requests with. */
export interface MusicRequestRunnerDeps {
  readonly resolver: ScoreResolver;
  readonly starts: ScoreStarts;
  readonly conductor: Conductor;
  readonly player: MusicPlayer;
  readonly bank: NoteBank;
  readonly log: Logger;
}

/** Performs music requests in order; only the latest one starts. */
export class MusicRequestRunner {
  readonly #deps: MusicRequestRunnerDeps;
  #request: object | null = null;
  #generation = 0;

  constructor(deps: MusicRequestRunnerDeps) {
    this.#deps = deps;
  }

  /** Performs `request`; a score, style or MIDI request starts once resolved and prepared. */
  perform(request: MusicRequest): void {
    const { starts, player, resolver, conductor, log } = this.#deps;
    this.#request = null;
    starts.cancelWaiting();
    if (request.kind === "track") {
      player.play(request.track, request.options);
      return;
    }
    if (request.kind === "stop") {
      starts.stop(fadeSeconds(request.options.fadeS));
      return;
    }
    const token = {};
    this.#request = token;
    resolver.resolve(request).then(async (resolved) => {
      if (this.#request !== token) return;
      // Playing the score already current (same name) is a no-op.
      if (resolved === null || conductor.current?.score.name === resolved.score.name) {
        this.#request = null;
        return;
      }
      const generation = ++this.#generation;
      await starts.prepare(resolved.score, generation);
      if (this.#request !== token) return;
      this.#request = null;
      starts.begin({ ...resolved, options: request.options, generation });
    }).catch((error) => log.error(`The music request failed: ${error}`));
  }

  /** Resolves and prepares music ahead of playing it. */
  async prepare(music: MusicPrepareTarget): Promise<void> {
    const resolved = await this.#deps.resolver.resolve(prepareRequest(music));
    if (resolved !== null) await this.#deps.starts.prepare(resolved.score, ++this.#generation);
  }

  /**
   * The Toy Instrument `name` was redefined: the note bank dropped its buffers, so the current
   * score renders them again (its notes count as missed until they are ready).
   */
  instrumentRedefined(name: string): void {
    const run = this.#deps.conductor.current;
    if (run === null || !usesInstrument(run.score, name)) return;
    this.#deps.bank.prepare(run.score, run.generation)
      .catch((error) => this.#deps.log.error(`Toy Instrument ${name} could not render: ${error}`));
  }

  /** Forgets a request still resolving. */
  cancel(): void {
    this.#request = null;
  }
}

/** True when a note of `score` plays the Toy Instrument `name`. */
function usesInstrument(score: MusicScore, name: string): boolean {
  for (const section of score.sections) {
    for (const notes of Object.values(section.notes ?? {})) {
      if (notes.some((note) => note.instrument === name)) return true;
    }
  }
  return false;
}
