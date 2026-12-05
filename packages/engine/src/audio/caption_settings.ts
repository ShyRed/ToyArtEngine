/**
 * The eager half of the captions glue (AUD-13, A11Y-05, A11Y-10; M14 contract §14, §16.3): the
 * settings applier's `captions` target (`SettingsCaptionsTarget`). It keeps which lines show and
 * whether Sound Cue Indicators are on, and passes the settings to `ui.subtitles` and
 * `ui.soundCues`. Routing the runtime's caption cues (`CaptionRouter` in `audio_ui_glue.ts`) loads
 * with the lazy audio entry, since cues only arrive once the runtime exists.
 *
 * @module
 */

import type { SubtitleOptions, UiRuntime } from "@toyart/ui";
import type { SettingsCaptionsTarget } from "../settings/apply_settings.ts";

/** The caption widgets the glue drives (`ui.subtitles`, `ui.soundCues`). */
export type CaptionUi = Pick<UiRuntime, "subtitles" | "soundCues">;

/** The caption settings and the widgets they go to (read by `CaptionRouter`). */
export class CaptionSettings implements SettingsCaptionsTarget {
  /** The widgets, once attached. */
  ui: CaptionUi | null = null;
  /** Speech lines show (`accessibility.subtitles`). */
  speech = true;
  /** Sound captions show (`accessibility.captions`). */
  sounds = false;
  /** Sound Cue Indicators show (`accessibility.soundCues`). */
  soundCues = false;
  /** Called when the Sound Cue Indicators are switched off (the router forgets its cues). */
  onSoundCuesOff: (() => void) | null = null;

  /** The widgets to drive (the Game's `ui`). */
  attach(ui: CaptionUi): void {
    this.ui = ui;
  }

  configureSubtitles(options: SubtitleOptions): void {
    this.speech = options.speech;
    this.sounds = options.sounds;
    this.ui?.subtitles.configure(options);
  }

  setSoundCues(enabled: boolean): void {
    this.soundCues = enabled;
    if (!enabled) this.onSoundCuesOff?.();
    this.ui?.soundCues.setEnabled(enabled);
  }
}
