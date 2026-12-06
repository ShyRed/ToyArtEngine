/**
 * The music library of one runtime (M15 contract §9.1, §11.1): Game Music Styles, Toy Instruments
 * and Music Scores by name over the shipped ones, plus the sequencer, validation and General MIDI
 * tables of `@toyart/procgen/music`, which it loads on demand (Invariant 2: only lazy code reaches
 * that module). A Game style or instrument with a shipped name replaces it for that Game.
 *
 * Until the module has loaded, definitions are kept unvalidated and checked when it arrives (an
 * invalid one is logged and dropped); afterwards `define*` validates at once and throws.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import type {
  DrumPiece,
  MusicScore,
  MusicSong,
  MusicStyle,
  SongOverrides,
  ToyInstrument,
} from "@toyart/procgen";
import { logCaught } from "../log_caught.ts";

/** The lazy module's surface the runtime uses (`@toyart/procgen/music`). */
export type ProcgenMusicModule = Pick<
  typeof import("@toyart/procgen/music"),
  | "generateSong"
  | "musicAreaSeed"
  | "validateMusicStyle"
  | "validateToyInstrument"
  | "validateMusicScore"
  | "SHIPPED_MUSIC_STYLES"
  | "TOY_INSTRUMENTS"
  | "gmDrumPiece"
>;

/** Loads `@toyart/procgen/music` (the default import, or a test module). */
export type ProcgenMusicLoader = () => Promise<ProcgenMusicModule>;

/** The default loader: a dynamic import, so the sequencer stays out of every eager chunk. */
export const loadProcgenMusic: ProcgenMusicLoader = () => import("@toyart/procgen/music");

/** Game and shipped music data by name. */
export class MusicLibrary {
  readonly #log: Logger;
  readonly #styles = new Map<string, MusicStyle>();
  readonly #instruments = new Map<string, ToyInstrument>();
  readonly #scores = new Map<string, MusicScore>();
  /** Resolves once the module loaded (or failed to, logged). */
  readonly ready: Promise<void>;
  #module: ProcgenMusicModule | null = null;

  constructor(log: Logger, load: ProcgenMusicLoader = loadProcgenMusic) {
    this.#log = log;
    this.ready = load().then(
      (module) => this.#arrived(module),
      (error) => log.error(`@toyart/procgen/music could not load; music stays silent: ${error}`),
    );
  }

  /** True once `@toyart/procgen/music` has loaded. */
  get loaded(): boolean {
    return this.#module !== null;
  }

  /** Defines or replaces a Game Music Style (TAE7960 once the module has loaded). */
  defineStyle(style: MusicStyle): void {
    const valid = this.#module ? this.#module.validateMusicStyle(style) : style;
    this.#replaceLog("Music Style", valid.name, this.#module?.SHIPPED_MUSIC_STYLES);
    this.#styles.set(valid.name, valid);
  }

  /** Defines or replaces a Game Toy Instrument (TAE7961 once the module has loaded). */
  defineInstrument(instrument: ToyInstrument): void {
    const valid = this.#module ? this.#module.validateToyInstrument(instrument) : instrument;
    this.#replaceLog("Toy Instrument", valid.name, this.#module?.TOY_INSTRUMENTS);
    this.#instruments.set(valid.name, valid);
  }

  /** Defines or replaces a Game Music Score (TAE7962 once the module has loaded). */
  defineScore(score: MusicScore): void {
    const valid = this.validateScore(score);
    this.#scores.set(valid.name, valid);
  }

  /** Validates a score (TAE7962) once the module has loaded; before, passes it through. */
  validateScore(score: MusicScore): MusicScore {
    return this.#module ? this.#module.validateMusicScore(score) : score;
  }

  /** A Music Style by name: Game styles, then the shipped ones. */
  style(name: string): MusicStyle | null {
    return this.#styles.get(name) ?? own(this.#module?.SHIPPED_MUSIC_STYLES, name);
  }

  /** A Toy Instrument by name: Game instruments, then `TOY_INSTRUMENTS`. */
  instrument(name: string): ToyInstrument | null {
    return this.#instruments.get(name) ?? own(this.#module?.TOY_INSTRUMENTS, name);
  }

  /** A defined Music Score by name. */
  score(name: string): MusicScore | null {
    return this.#scores.get(name) ?? null;
  }

  /** Names of the defined scores (for error hints). */
  scoreNames(): string[] {
    return [...this.#scores.keys()];
  }

  /** Names of the known styles (for error hints). */
  styleNames(): string[] {
    return [
      ...new Set([
        ...this.#styles.keys(),
        ...Object.keys(this.#module?.SHIPPED_MUSIC_STYLES ?? {}),
      ]),
    ];
  }

  /** General MIDI percussion key → drum piece ("shaker" before the module loaded). */
  drumPiece(key: number): DrumPiece {
    return this.#module?.gmDrumPiece(key) ?? "shaker";
  }

  /** Generates a song (the module must have loaded: await {@link ready}). */
  generateSong(style: MusicStyle, seed: number, overrides?: SongOverrides): MusicSong {
    return this.#required().generateSong(style, seed, overrides);
  }

  /** The seed of a Game World area (the module must have loaded). */
  musicAreaSeed(worldSeed: number, area: string): number {
    return this.#required().musicAreaSeed(worldSeed, area);
  }

  #required(): ProcgenMusicModule {
    if (this.#module === null) throw new Error("@toyart/procgen/music has not loaded");
    return this.#module;
  }

  /** Validates what was defined before the module arrived; invalid entries are logged and dropped. */
  #arrived(module: ProcgenMusicModule): void {
    this.#module = module;
    const revalidate = <T extends { readonly name: string }>(
      map: Map<string, T>,
      validate: (value: unknown) => T,
    ) => {
      for (const [name, value] of [...map]) {
        try {
          map.set(name, validate(value));
        } catch (error) {
          map.delete(name);
          logCaught(this.#log, error);
        }
      }
    };
    revalidate(this.#styles, module.validateMusicStyle);
    revalidate(this.#instruments, module.validateToyInstrument);
    revalidate(this.#scores, module.validateMusicScore);
  }

  #replaceLog(kind: string, name: string, shipped: Readonly<Record<string, unknown>> | undefined) {
    if (shipped !== undefined && Object.hasOwn(shipped, name)) {
      this.#log.debug(`The Game's ${kind} "${name}" replaces the shipped one.`);
    }
  }
}

/** `record[name]` when it is the record's own entry, else null. */
function own<T>(record: Readonly<Record<string, T>> | undefined, name: string): T | null {
  return record !== undefined && Object.hasOwn(record, name) ? record[name] : null;
}
