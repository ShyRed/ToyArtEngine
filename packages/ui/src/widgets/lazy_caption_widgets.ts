/**
 * `ui.subtitles` and `ui.soundCues` (M14 contract §2.3, §14.2, §14.3) as small eager facades: the
 * widget code (`subtitles.ts`, `sound_cues.ts`) loads through `import()` the first time a line or
 * a cue is shown, so it stays out of a Game's eager chunks. `configure` and `setEnabled` only
 * store their values until then (applying settings never loads a widget); calls made while the
 * module loads are replayed in order once it is there.
 *
 * The facades validate every call themselves (TAE9405), so a bad argument throws at the call site
 * even before the widget exists. The part takes part in the flush once a widget has loaded.
 *
 * @module
 */

import { getLogger, type ValidationProblem } from "@toyart/core";
import type { UiFramePart } from "../bindings/flush.ts";
import { uiErrors } from "../ui_errors.ts";
import type { UiPartDeps } from "../ui_runtime_types.ts";
import type {
  SoundCue,
  SoundCuesWidget,
  SubtitleLine,
  SubtitleOptions,
  SubtitlesWidget,
} from "./caption_widget_types.ts";

/** The subtitle options before any `configure` (settings defaults of M14 §15). */
export const DEFAULT_SUBTITLE_OPTIONS: SubtitleOptions = /* @__PURE__ */ Object.freeze({
  size: "medium",
  background: 0.6,
  speech: true,
  sounds: false,
});

/** A loaded widget: its API and its flush hooks. */
export interface CaptionWidgetPart<W> extends UiFramePart {
  readonly widget: W;
}

/** How the widget modules are loaded (tests pass synchronous or failing loaders). */
export interface CaptionWidgetLoaders {
  subtitles(): Promise<
    (deps: UiPartDeps, options: SubtitleOptions) => CaptionWidgetPart<SubtitlesWidget>
  >;
  soundCues(): Promise<(deps: UiPartDeps, enabled: boolean) => CaptionWidgetPart<SoundCuesWidget>>;
}

/** The default loaders: dynamic imports Vite splits into their own chunks. */
const DEFAULT_LOADERS: CaptionWidgetLoaders = {
  subtitles: () => import("./subtitles.ts").then((module) => module.createSubtitles),
  soundCues: () => import("./sound_cues.ts").then((module) => module.createSoundCues),
};

/** The caption widgets part of a ui runtime. */
export interface UiCaptionWidgetsPart extends UiFramePart {
  readonly subtitles: SubtitlesWidget;
  readonly soundCues: SoundCuesWidget;
  /** Resolves once every widget whose loading has started is ready (tests, automation). */
  whenLoaded(): Promise<void>;
}

/** Problems of a subtitle line (TAE9405). */
export function subtitleLineProblems(line: SubtitleLine): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if (!Number.isFinite(line.id)) problems.push({ path: "id", message: "a finite number" });
  if (line.kind !== "speech" && line.kind !== "sound") {
    problems.push({ path: "kind", message: '"speech" or "sound"' });
  }
  if (typeof line.text !== "string" || line.text === "") {
    problems.push({ path: "text", message: "a String Table key" });
  }
  if (line.speaker !== undefined && typeof line.speaker !== "string") {
    problems.push({ path: "speaker", message: "a String Table key" });
  }
  if (!(line.durationS >= 0)) problems.push({ path: "durationS", message: "0 seconds or more" });
  return problems;
}

/** Problems of subtitle options (TAE9405). */
export function subtitleOptionsProblems(options: Partial<SubtitleOptions>): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  const { size, background, speech, sounds } = options;
  if (size !== undefined && size !== "small" && size !== "medium" && size !== "large") {
    problems.push({ path: "size", message: '"small", "medium" or "large"' });
  }
  if (background !== undefined && !(background >= 0 && background <= 1)) {
    problems.push({ path: "background", message: "an opacity 0..1" });
  }
  for (const [path, value] of [["speech", speech], ["sounds", sounds]] as const) {
    if (value !== undefined && typeof value !== "boolean") {
      problems.push({ path, message: "true or false" });
    }
  }
  return problems;
}

/** Problems of a sound cue (TAE9405). */
export function soundCueProblems(cue: SoundCue): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if (!Number.isFinite(cue.id)) problems.push({ path: "id", message: "a finite number" });
  if (!Number.isFinite(cue.yaw)) problems.push({ path: "yaw", message: "finite radians" });
  if (cue.label !== undefined && typeof cue.label !== "string") {
    problems.push({ path: "label", message: "a String Table key" });
  }
  if (!(cue.durationS >= 0)) problems.push({ path: "durationS", message: "0 seconds or more" });
  return problems;
}

/** Throws TAE9405 for `site` when `problems` is not empty. */
export function assertNoProblems(site: string, problems: ValidationProblem[]): void {
  if (problems.length > 0) throw uiErrors.invalidUiArguments({ site }, problems);
}

/**
 * One lazily loaded widget: the loaded part, the calls waiting for it, the load promise (non-null
 * only while a load is in flight). A failed load drops the waiting calls and is retried by the
 * next {@link use}; until then {@link ifStarted} drops its calls, so per-Frame updates never pile up.
 */
class LazyWidget<W> {
  part: CaptionWidgetPart<W> | null = null;
  #queue: ((widget: W) => void)[] = [];
  #loading: Promise<void> | null = null;
  #disposed = false;
  #warned = false;
  readonly #name: string;
  readonly #load: () => Promise<() => CaptionWidgetPart<W>>;

  constructor(name: string, load: () => Promise<() => CaptionWidgetPart<W>>) {
    this.#name = name;
    this.#load = load;
  }

  /** Runs `call` on the widget now, or queues it and starts loading. */
  use(call: (widget: W) => void): void {
    if (this.part !== null) call(this.part.widget);
    else if (!this.#disposed) {
      this.#queue.push(call);
      this.#start();
    }
  }

  /** Runs `call` on the widget if loaded, or queues it while a load is in flight. */
  ifStarted(call: (widget: W) => void): void {
    if (this.part !== null) call(this.part.widget);
    else if (this.#loading !== null && !this.#disposed) this.#queue.push(call);
  }

  /** Drops the calls still waiting (nothing loaded yet to undo). */
  clearQueue(): void {
    this.#queue.length = 0;
  }

  get loading(): Promise<void> {
    return this.#loading ?? Promise.resolve();
  }

  dispose(): void {
    this.#disposed = true;
    this.#queue.length = 0;
    this.part?.dispose?.();
    this.part = null;
  }

  #start(): void {
    this.#loading ??= this.#load().then((create) => {
      if (this.#disposed) return;
      this.part = create();
      const queued = this.#queue;
      this.#queue = [];
      for (const call of queued) call(this.part.widget);
    }).catch((error) => {
      this.#queue.length = 0;
      this.#loading = null;
      if (this.#warned) return;
      this.#warned = true;
      getLogger("ui").warn(`${this.#name} could not load: ${(error as Error)?.message ?? error}`);
    });
  }
}

/** Creates the caption widgets part of one runtime. */
export function createCaptionWidgets(
  deps: UiPartDeps,
  loaders: CaptionWidgetLoaders = DEFAULT_LOADERS,
): UiCaptionWidgetsPart {
  let options: SubtitleOptions = DEFAULT_SUBTITLE_OPTIONS;
  let cuesEnabled = true;
  const subtitles = new LazyWidget<SubtitlesWidget>(
    "ui.subtitles",
    () => loaders.subtitles().then((create) => () => create(deps, options)),
  );
  const cues = new LazyWidget<SoundCuesWidget>(
    "ui.soundCues",
    () => loaders.soundCues().then((create) => () => create(deps, cuesEnabled)),
  );

  const subtitlesFacade: SubtitlesWidget = {
    show(line) {
      assertNoProblems("ui.subtitles.show", subtitleLineProblems(line));
      if (line.kind === "speech" ? !options.speech : !options.sounds) return;
      subtitles.use((widget) => widget.show(line));
    },
    end: (id) => subtitles.ifStarted((widget) => widget.end(id)),
    configure(change) {
      assertNoProblems("ui.subtitles.configure", subtitleOptionsProblems(change));
      options = { ...options, ...change };
      subtitles.part?.widget.configure(change);
    },
    get visibleLines() {
      return subtitles.part?.widget.visibleLines ?? 0;
    },
  };

  const cuesFacade: SoundCuesWidget = {
    show(cue) {
      assertNoProblems("ui.soundCues.show", soundCueProblems(cue));
      if (!cuesEnabled) return;
      cues.use((widget) => widget.show(cue));
    },
    update(id, yaw) {
      if (cues.part !== null) cues.part.widget.update(id, yaw);
      else cues.ifStarted((widget) => widget.update(id, yaw));
    },
    end: (id) => cues.ifStarted((widget) => widget.end(id)),
    setEnabled(enabled) {
      cuesEnabled = enabled;
      if (!enabled) cues.clearQueue();
      cues.part?.widget.setEnabled(enabled);
    },
  };

  return {
    subtitles: subtitlesFacade,
    soundCues: cuesFacade,
    whenLoaded: () => Promise.all([subtitles.loading, cues.loading]).then(() => {}),
    evaluate(frame) {
      subtitles.part?.evaluate?.(frame);
      cues.part?.evaluate?.(frame);
    },
    read() {
      subtitles.part?.read?.();
      cues.part?.read?.();
    },
    write() {
      subtitles.part?.write?.();
      cues.part?.write?.();
    },
    dispose() {
      subtitles.dispose();
      cues.dispose();
    },
  };
}
