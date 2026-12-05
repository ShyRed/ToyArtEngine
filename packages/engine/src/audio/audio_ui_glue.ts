/**
 * Captions and Sound Cue Indicators glue (AUD-13, A11Y-05, A11Y-10; M14 contract §14, §16.3):
 * `game.audio.onCaption` cues go to `ui.subtitles` (speech lines while `accessibility.subtitles`
 * is on, sound captions while `accessibility.captions` is on) and, for spatial voices with
 * `indicate`, to `ui.soundCues` while `accessibility.soundCues` is on; each Frame the indicators
 * turn with their voice's listener-relative yaw.
 *
 * `ui` never imports `audio`: this router is the only place they meet. It reads which lines show
 * from the eager {@link CaptionSettings} (the settings applier's `captions` target), so it never
 * wakes the lazily loaded widgets for lines that would be hidden anyway. It loads with the lazy
 * audio entry (`audio_lazy.ts`), since caption cues only arrive once the runtime exists.
 *
 * @module
 */

import type { CaptionCue } from "@toyart/audio";
import type { SubtitleOptions } from "@toyart/ui";
import type { SettingsCaptionsTarget } from "../settings/apply_settings.ts";
import { CaptionSettings, type CaptionUi } from "./caption_settings.ts";

export type { CaptionUi } from "./caption_settings.ts";

/** Indicators tracked for yaw updates (the widget shows at most 8). */
const MAX_TRACKED_CUES = 8;

/** Reads a voice's listener-relative yaw (`AudioRuntimeHandle.voiceYaw`); NaN once it ended. */
export interface VoiceYawSource {
  voiceYaw(id: number): number;
}

/** Routes caption cues to the widgets and keeps the indicators pointing at their voices. */
export class CaptionRouter implements SettingsCaptionsTarget {
  readonly #settings: CaptionSettings;
  /** Looping captioned voices whose subtitle line is showing (ended by their `durationS: 0` cue). */
  readonly #loopLines = new Set<number>();
  readonly #cueIds = new Float64Array(MAX_TRACKED_CUES);
  /** 1 where the tracked cue belongs to a looping voice (`durationS: Infinity`). */
  readonly #cueLoops = new Uint8Array(MAX_TRACKED_CUES);
  #cueCount = 0;
  #oldestCue = 0;

  /** Routes by `settings` (the Game's eager caption settings; a fresh one by default). */
  constructor(settings: CaptionSettings = new CaptionSettings()) {
    this.#settings = settings;
    settings.onSoundCuesOff = () => this.#cueCount = 0;
  }

  /** The widgets to drive (the Game's `ui`; stored in the settings). */
  attach(ui: CaptionUi): void {
    this.#settings.attach(ui);
  }

  /** Sound Cue Indicators being turned each Frame. */
  get trackedCues(): number {
    return this.#cueCount;
  }

  configureSubtitles(options: SubtitleOptions): void {
    this.#settings.configureSubtitles(options);
  }

  setSoundCues(enabled: boolean): void {
    this.#settings.setSoundCues(enabled);
  }

  /** One caption cue from `game.audio.onCaption`. */
  handle(cue: CaptionCue): void {
    const settings = this.#settings;
    const ui = settings.ui;
    if (ui === null) return;
    if (cue.durationS === 0) {
      if (this.#loopLines.delete(cue.id)) ui.subtitles.end(cue.id);
      // Also untracked ids: the widget may still show an indicator the router stopped tracking
      // (ending an unknown id is a no-op there).
      this.#untrack(cue.id);
      if (settings.soundCues) ui.soundCues.end(cue.id);
      return;
    }
    if (cue.kind === "speech" ? settings.speech : settings.sounds) {
      ui.subtitles.show({
        id: cue.id,
        kind: cue.kind,
        text: cue.text,
        ...(cue.speaker === null ? {} : { speaker: cue.speaker }),
        durationS: cue.durationS,
      });
      if (cue.durationS === Infinity) this.#loopLines.add(cue.id);
    }
    if (settings.soundCues && cue.indicate && cue.yaw !== null) {
      ui.soundCues.show({ id: cue.id, yaw: cue.yaw, label: cue.text, durationS: cue.durationS });
      this.#track(cue.id, cue.durationS === Infinity);
    }
  }

  /**
   * Turns every tracked indicator toward its voice (once per Frame, after the audio Systems moved
   * the spatial voices); a voice that ended stops being tracked (its indicator fades on its own).
   * Allocation-free.
   */
  updateYaws(voices: VoiceYawSource): void {
    const ui = this.#settings.ui;
    if (ui === null) return;
    let index = 0;
    while (index < this.#cueCount) {
      const id = this.#cueIds[index];
      const yaw = voices.voiceYaw(id);
      if (Number.isNaN(yaw)) {
        this.#removeAt(index);
        continue;
      }
      ui.soundCues.update(id, yaw);
      index++;
    }
  }

  #track(id: number, loop: boolean): void {
    for (let i = 0; i < this.#cueCount; i++) if (this.#cueIds[i] === id) return;
    if (this.#cueCount < MAX_TRACKED_CUES) {
      this.#cueIds[this.#cueCount] = id;
      this.#cueLoops[this.#cueCount++] = loop ? 1 : 0;
      return;
    }
    // Full: the widget replaced one of its own indicators too, never a loop's (its time left is
    // endless); drop a tracked one-shot, round-robin, and a loop only when all are loops.
    let index = this.#oldestCue;
    for (let step = 0; step < MAX_TRACKED_CUES; step++) {
      const candidate = (this.#oldestCue + step) % MAX_TRACKED_CUES;
      if (this.#cueLoops[candidate] === 0) {
        index = candidate;
        break;
      }
    }
    this.#cueIds[index] = id;
    this.#cueLoops[index] = loop ? 1 : 0;
    this.#oldestCue = (index + 1) % MAX_TRACKED_CUES;
  }

  #untrack(id: number): void {
    for (let i = 0; i < this.#cueCount; i++) {
      if (this.#cueIds[i] === id) {
        this.#removeAt(i);
        return;
      }
    }
  }

  #removeAt(index: number): void {
    this.#cueCount--;
    this.#cueIds[index] = this.#cueIds[this.#cueCount];
    this.#cueLoops[index] = this.#cueLoops[this.#cueCount];
    if (this.#oldestCue >= this.#cueCount) this.#oldestCue = 0;
  }
}
