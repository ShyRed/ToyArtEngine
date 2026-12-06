/**
 * What the music box panel's controls do (M15 §12.1), apart from the DOM: the intensity slider,
 * the style select, the procedural / stems mode switch, the section buttons, the MIDI select and
 * the local `.mid` file, all through `game.audio.music`, plus the live readout text. Kept free of
 * the DOM so tests drive it with a fake music API; `music_box_panel.ts` builds the elements.
 *
 * @module
 */

import type { MusicApi } from "@toyart/engine";
import { TOY_BAND_STEMS_SCORE_NAME } from "./toy_band_stems.ts";

/** The Music Styles the style select offers (the shipped ones). */
export const MUSIC_BOX_STYLES = ["cozy-village", "bouncy-meadow"] as const;
/** The MIDI tunes the MIDI select offers. */
export const MUSIC_BOX_MIDI = ["midi.music-box-waltz", "midi.shop-tune"] as const;
/** Section names of a procedural song of a shipped style (its form `A A2 B A`). */
export const PROCEDURAL_SECTIONS = ["A", "A2", "B"] as const;
/** Section names of the stems score. */
export const STEM_SECTIONS = ["A"] as const;

/** Procedural songs or the recorded stems. */
export type MusicBoxMode = "procedural" | "stems";

/** The part of `game.audio.music` the controls use. */
export type MusicBoxMusic = Pick<
  MusicApi,
  | "intensity"
  | "playStyle"
  | "playScore"
  | "playMidi"
  | "setSection"
  | "section"
  | "layers"
  | "clock"
  | "score"
>;

/** The panel's state and actions. */
export class MusicBoxControls {
  readonly #music: MusicBoxMusic;
  #mode: MusicBoxMode = "procedural";
  #style: string = MUSIC_BOX_STYLES[0];

  constructor(music: MusicBoxMusic) {
    this.#music = music;
  }

  /** The current mode. */
  get mode(): MusicBoxMode {
    return this.#mode;
  }

  /** The selected Music Style. */
  get style(): string {
    return this.#style;
  }

  /** The section buttons of the current mode. */
  sections(): readonly string[] {
    return this.#mode === "stems" ? STEM_SECTIONS : PROCEDURAL_SECTIONS;
  }

  /** Sets the intensity target (clamped to 0..1 by the music API). */
  setIntensity(value: number): void {
    this.#music.intensity = value;
  }

  /** Selects a style; in procedural mode its song plays at once. */
  setStyle(style: string): void {
    this.#style = style;
    if (this.#mode === "procedural") this.#music.playStyle(style);
  }

  /** Switches between a procedural song of the selected style and `score.toy-band-stems`. */
  setMode(mode: MusicBoxMode): void {
    this.#mode = mode;
    if (mode === "stems") this.#music.playScore(TOY_BAND_STEMS_SCORE_NAME);
    else this.#music.playStyle(this.#style);
  }

  /** Switches section on the next bar. */
  setSection(name: string): void {
    this.#music.setSection(name);
  }

  /** Plays a `midi.*` Asset. */
  playMidiAsset(id: string): void {
    this.#music.playMidi(id);
  }

  /** Plays the bytes of a local `.mid` file. */
  playMidiBytes(bytes: Uint8Array): void {
    this.#music.playMidi(bytes);
  }

  /** "bar 3 · beat 2 · section A · layers base, rhythm", or "no music" while the clock stands. */
  readout(): string {
    const music = this.#music;
    const clock = music.clock;
    if (!clock.running || !Number.isFinite(clock.beat)) return "no music";
    const beat = Math.max(0, Math.floor(clock.beat));
    const bar = Math.floor(beat / clock.beatsPerBar) + 1;
    const beatInBar = beat % clock.beatsPerBar + 1;
    const active = music.layers().filter((layer) => layer.active).map((layer) => layer.name);
    return `bar ${bar} · beat ${beatInBar} · section ${music.section ?? "-"} · layers ${
      active.length > 0 ? active.join(", ") : "none"
    }`;
  }
}
