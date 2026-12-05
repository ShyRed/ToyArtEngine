/**
 * Subtitles (AUD-13, A11Y-05; M14 contract §14.2): caption lines in the `bottom` slot. Loaded on
 * first use through `lazy_caption_widgets.ts`, which validates every call first.
 *
 * - At most 3 lines (oldest leaves first); a line stays `max(durationS, 1.5) + 0.5` s of real time,
 *   a looping sound's line (`durationS: Infinity`) at most 8 s unless `end` comes first.
 * - Speech lines read `Speaker: text` (speaker bold); sound captions read `[text]` in italics. The
 *   texts are String Table keys looked up through `ui.localization.t`; a locale change re-renders.
 * - Every new line is announced politely through the Overlay's live region; the visible lines are
 *   `aria-hidden`, so screen readers hear each line once.
 * - Sizes are classes (`toy-subtitles--small|medium|large`), the plate opacity is the custom
 *   property `--toy-subtitle-bg-opacity`; reduced motion swaps the slide-in for a fade (CSS).
 * - Three pooled line elements are built once; the flush writes the DOM only when a line changed.
 *   Headless without a document the lines and timers still run.
 *
 * @module
 */

import type { UiElement } from "../dom/ui_dom.ts";
import type { UiPartDeps } from "../ui_runtime_types.ts";
import type { SubtitleLine, SubtitleOptions, SubtitlesWidget } from "./caption_widget_types.ts";
import type { CaptionWidgetPart } from "./lazy_caption_widgets.ts";

/** Most lines visible at once (TUNED). */
export const MAX_SUBTITLE_LINES = 3;
/** Shortest time a line is shown before its tail, s (TUNED). */
const SUBTITLE_MIN_S = 1.5;
/** Extra reading time after the sound, s (TUNED). */
const SUBTITLE_TAIL_S = 0.5;
/** How long a looping sound's line stays without `end`, s (TUNED). */
const SUBTITLE_LOOP_CAP_S = 8;

/** Seconds a line for a sound of `durationS` stays visible. */
export function subtitleLineSeconds(durationS: number): number {
  return Number.isFinite(durationS)
    ? Math.max(durationS, SUBTITLE_MIN_S) + SUBTITLE_TAIL_S
    : SUBTITLE_LOOP_CAP_S;
}

/** One shown line. */
interface ShownLine {
  readonly line: SubtitleLine;
  remaining: number;
  /** Announced in the next write pass. */
  announce: boolean;
}

/** One pooled line element. */
interface LineSlot {
  readonly element: UiElement;
  readonly speaker: UiElement;
  readonly text: UiElement;
  /** The line rendered into it, or null when hidden. */
  shown: SubtitleLine | null;
}

/** Creates the subtitles widget of one runtime with the current options. */
export function createSubtitles(
  deps: UiPartDeps,
  initial: SubtitleOptions,
): CaptionWidgetPart<SubtitlesWidget> {
  let options = initial;
  const lines: ShownLine[] = [];
  const slots: LineSlot[] = [];
  let root: UiElement | null = null;
  let unmount: (() => void) | null = null;
  let linesDirty = true;
  let lookDirty = true;

  const t = (key: string, args?: Readonly<Record<string, string>>) =>
    deps.ui.localization.t(key, args);
  const removeLocale = deps.ui.localization.onChange(() => {
    for (const slot of slots) slot.shown = null;
    linesDirty = true;
  });

  const shows = (line: SubtitleLine) => line.kind === "speech" ? options.speech : options.sounds;
  const removeAt = (index: number) => {
    lines.splice(index, 1);
    linesDirty = true;
  };

  /** What a line says, as read aloud. */
  const spoken = (line: SubtitleLine): string => {
    const words = t(line.text);
    if (line.kind === "sound") return t("engine.subtitles.sound", { text: words });
    return line.speaker === undefined
      ? words
      : t("engine.subtitles.speech", { speaker: t(line.speaker), text: words });
  };

  const buildRoot = (): boolean => {
    const document = deps.document;
    if (root !== null) return true;
    if (document === null || !deps.overlay.attached) return false;
    root = document.createElement("div");
    root.setAttribute("aria-hidden", "true");
    for (let i = 0; i < MAX_SUBTITLE_LINES; i++) {
      const element = document.createElement("div");
      element.setAttribute("class", "toy-subtitles__line");
      element.toggleAttribute("hidden", true);
      const speaker = document.createElement("strong");
      speaker.setAttribute("class", "toy-subtitles__speaker");
      const text = document.createElement("span");
      text.setAttribute("class", "toy-subtitles__text");
      element.append(speaker, text);
      root.append(element);
      slots.push({ element, speaker, text, shown: null });
    }
    unmount = deps.ui.mount("bottom", root);
    return true;
  };

  const render = (slot: LineSlot, line: SubtitleLine | undefined) => {
    if (line === undefined) {
      if (slot.shown !== null) slot.element.toggleAttribute("hidden", true);
      slot.shown = null;
      return;
    }
    if (slot.shown === line) return;
    slot.shown = line;
    const sound = line.kind === "sound";
    slot.element.classList.toggle("toy-subtitles__line--sound", sound);
    const named = !sound && line.speaker !== undefined;
    slot.speaker.toggleAttribute("hidden", !named);
    slot.speaker.textContent = named
      ? t("engine.subtitles.speaker", { speaker: t(line.speaker!) })
      : "";
    slot.text.textContent = sound ? t("engine.subtitles.sound", { text: t(line.text) }) : t(
      line.text,
    );
    slot.element.toggleAttribute("hidden", false);
  };

  const widget: SubtitlesWidget = {
    show(line) {
      if (!shows(line)) return;
      const existing = lines.findIndex((shown) => shown.line.id === line.id);
      if (existing >= 0) removeAt(existing);
      while (lines.length >= MAX_SUBTITLE_LINES) removeAt(0);
      lines.push({ line, remaining: subtitleLineSeconds(line.durationS), announce: true });
      linesDirty = true;
    },
    end(id) {
      const index = lines.findIndex((shown) => shown.line.id === id);
      if (index >= 0) removeAt(index);
    },
    configure(change) {
      options = { ...options, ...change };
      for (let i = lines.length - 1; i >= 0; i--) if (!shows(lines[i].line)) removeAt(i);
      lookDirty = true;
    },
    get visibleLines() {
      return lines.length;
    },
  };

  return {
    widget,
    evaluate(frame) {
      for (let i = lines.length - 1; i >= 0; i--) {
        const shown = lines[i];
        shown.remaining -= frame.realDelta;
        if (shown.remaining <= 1e-9) removeAt(i);
      }
    },
    write() {
      for (let i = 0; i < lines.length; i++) {
        const shown = lines[i];
        if (!shown.announce) continue;
        shown.announce = false;
        deps.ui.announce(spoken(shown.line));
      }
      if (!(linesDirty || lookDirty) || (lines.length === 0 && root === null) || !buildRoot()) {
        return;
      }
      if (lookDirty) {
        root!.setAttribute("class", `toy-subtitles toy-subtitles--${options.size}`);
        root!.style.setProperty("--toy-subtitle-bg-opacity", String(options.background));
        lookDirty = false;
      }
      if (linesDirty) {
        for (let i = 0; i < slots.length; i++) render(slots[i], lines[i]?.line);
        linesDirty = false;
      }
    },
    dispose() {
      removeLocale();
      unmount?.();
      unmount = null;
      root = null;
      slots.length = 0;
      lines.length = 0;
    },
  };
}
