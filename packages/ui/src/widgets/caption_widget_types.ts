/**
 * The public shapes of the two caption widgets (AUD-13, A11Y-05, A11Y-10; M14 contract §14.2,
 * §14.3): `ui.subtitles` and `ui.soundCues`. Types only, so eager code can name them while the
 * widget code itself loads on first use (`lazy_caption_widgets.ts`).
 *
 * @module
 */

/** How subtitles look and which lines they show (`ui.subtitles.configure`). */
export interface SubtitleOptions {
  /** Text size: 1.0, 1.35 or 1.75 × the body font size. Default "medium". */
  readonly size: "small" | "medium" | "large";
  /** Opacity 0..1 of the plate behind the lines. Default 0.6. */
  readonly background: number;
  /** Show speech lines (subtitles). Default true. */
  readonly speech: boolean;
  /** Show sound captions. Default false. */
  readonly sounds: boolean;
}

/** One subtitle line (`ui.subtitles.show`). */
export interface SubtitleLine {
  /** Identifies the line for `end` (a `SoundId` when it comes from a caption cue). */
  readonly id: number;
  /** "speech" reads `Speaker: text`; "sound" reads `[text]` in italics. */
  readonly kind: "speech" | "sound";
  /** String Table key of the text. */
  readonly text: string;
  /** String Table key of the speaker (speech lines). */
  readonly speaker?: string;
  /** Seconds the sound lasts; `Infinity` for loops (the line stays until `end`, at most 8 s). */
  readonly durationS: number;
}

/** `ui.subtitles`: caption lines in the `bottom` slot, mounted on first use. */
export interface SubtitlesWidget {
  /**
   * Shows a line (or replaces the line with the same id) and announces it politely. At most 3
   * lines show; the oldest leaves first. A line stays `max(durationS, 1.5) + 0.5` s. A line whose
   * kind is switched off by `configure` is ignored.
   */
  show(line: SubtitleLine): void;
  /** Removes the line `id` now (nothing when it is not showing). */
  end(id: number): void;
  /** Changes size, plate opacity or the shown kinds; switching a kind off removes its lines. */
  configure(options: Partial<SubtitleOptions>): void;
  /** Lines showing now. */
  readonly visibleLines: number;
}

/** One Sound Cue Indicator (`ui.soundCues.show`). */
export interface SoundCue {
  /** Identifies the indicator for `update` and `end` (a `SoundId` from the engine glue). */
  readonly id: number;
  /** Direction, radians relative to the view: 0 = ahead (up on screen), +π/2 = right. */
  readonly yaw: number;
  /** String Table key of the caption shown under the arrow. */
  readonly label?: string;
  /** Seconds before the indicator fades (at least 1 s); `Infinity` until `end`. */
  readonly durationS: number;
}

/** `ui.soundCues`: a ring of arrows toward sounds in the `hud` layer. */
export interface SoundCuesWidget {
  /** Shows or refreshes an indicator; yaw radians relative to the view (0 = ahead/up on screen). */
  show(cue: SoundCue): void;
  /** Turns the indicator `id` toward `yaw` (no allocation; nothing when it is not showing). */
  update(id: number, yaw: number): void;
  /** Fades the indicator `id` out now. */
  end(id: number): void;
  /**
   * Off removes every indicator and ignores `show` until switched on again. Default on (the
   * engine applies `accessibility.soundCues` through this).
   */
  setEnabled(enabled: boolean): void;
}
