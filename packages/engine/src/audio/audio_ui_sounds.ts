/**
 * UI sounds glue (UI-24, M22 contract §15.3): plays the Audio Feel role of every `ui.sounds`
 * event on the `ui` Bus. `@toyart/ui` only emits the events and never imports audio; this file is
 * the one place they meet, like the caption router in `audio_ui_glue.ts`.
 *
 * | Event     | Sound Reference  | Default (Style Preset v4) |
 * | --------- | ---------------- | ------------------------- |
 * | `move`    | `feel.uiMove`    | `sfx.uiTick`              |
 * | `confirm` | `feel.uiConfirm` | `sfx.uiClick`             |
 * | `back`    | `feel.uiBack`    | `sfx.plasticClick`        |
 * | `open`    | `feel.uiOpen`    | `sfx.pop`                 |
 * | `close`   | `feel.uiClose`   | `sfx.whoosh`              |
 *
 * Nothing plays until the audio runtime exists (after the first user gesture), so no event queues
 * a sound and none warns; a held direction repeating menu moves plays at most one `move` sound per
 * {@link UI_MOVE_SOUND_INTERVAL_S} of real time. Eager and small: it imports no runtime code.
 *
 * @module
 */

import type { PlayOptions, SoundId, SoundRef } from "@toyart/audio";
import type { UiSoundEvent, UiSounds } from "@toyart/ui";

/** Shortest real time between two `move` sounds (M22 §15.3). */
export const UI_MOVE_SOUND_INTERVAL_S = 0.06;

/** The Audio Feel role each UI sound event plays. */
export const UI_SOUND_REFS: Readonly<Record<UiSoundEvent, SoundRef>> = /* @__PURE__ */ Object
  .freeze({
    move: "feel.uiMove",
    confirm: "feel.uiConfirm",
    back: "feel.uiBack",
    open: "feel.uiOpen",
    close: "feel.uiClose",
  });

/** What the glue needs of the `audio` Resource. */
export interface UiSoundAudio {
  readonly available: boolean;
  /** Null until the runtime exists (the first gesture); nothing plays before. */
  readonly runtime: unknown;
  play(sound: SoundRef, options?: PlayOptions): SoundId;
}

/** The play options of every UI sound: the `ui` Bus, never spatial. */
const UI_PLAY: PlayOptions = /* @__PURE__ */ Object.freeze({ bus: "ui", spatial: false });

/** Seconds of real time (`performance.now`). */
const realSeconds = () => performance.now() / 1000;

/** Plays UI sound events on one Game's audio. */
export class UiSoundPlayer {
  readonly #audio: UiSoundAudio;
  readonly #clock: () => number;
  #lastMove = Number.NEGATIVE_INFINITY;

  /** `clock`: seconds of real time (tests inject one). */
  constructor(audio: UiSoundAudio, clock: () => number = realSeconds) {
    this.#audio = audio;
    this.#clock = clock;
  }

  /** Plays the role of `event` (a no-op until audio started; `move` rate-limited). */
  handle(event: UiSoundEvent): void {
    const audio = this.#audio;
    if (!audio.available || audio.runtime === null) return;
    if (event === "move") {
      const now = this.#clock();
      if (now - this.#lastMove < UI_MOVE_SOUND_INTERVAL_S - 1e-9) return;
      this.#lastMove = now;
    }
    audio.play(UI_SOUND_REFS[event], UI_PLAY);
  }
}

/** Plays `ui.sounds` events on `audio`; returns the unsubscribe. */
export function installUiSounds(
  ui: { readonly sounds: UiSounds },
  audio: UiSoundAudio,
  clock?: () => number,
): () => void {
  const player = new UiSoundPlayer(audio, clock);
  return ui.sounds.on((event) => player.handle(event));
}
