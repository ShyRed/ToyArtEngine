/**
 * The dialogue typewriter (UI-24, M22 contract §15.1): a line revealed by grapheme clusters at
 * {@link TYPEWRITER_CPS} characters per second of real time, stepped in the write pass.
 *
 * - The whole line is in an `aria-live="polite"` region (visually hidden) from the start, so a
 *   screen reader reads it once; the revealed text and the laid-out but invisible rest are
 *   `aria-hidden`, so the box keeps its final size while the line types.
 * - `skip()` shows the whole line at once (the dialogue box calls it on a confirm while typing).
 * - Reduced motion, and a Frame without real time (a headless `game.step`), show the line at once.
 *
 * @module
 */

import type { UiElement, UiText } from "../dom/ui_dom.ts";
import type { UiRuntime } from "../ui_runtime_types.ts";

/** TUNED (M22 §15.1): characters (grapheme clusters) revealed per second. */
export const TYPEWRITER_CPS = 45;

/** The grapheme clusters of `text` in `locale` (one emoji or one accented letter is one). */
export function graphemesOf(text: string, locale: string): string[] {
  const segmenter = new Intl.Segmenter(locale, { granularity: "grapheme" });
  return Array.from(segmenter.segment(text), (segment) => segment.segment);
}

/** The reveal state of one line: how many graphemes show after how much real time. */
export class Typewriter {
  readonly graphemes: readonly string[];
  readonly #cps: number;
  #elapsed = 0;
  #shown = 0;

  constructor(graphemes: readonly string[], cps: number = TYPEWRITER_CPS) {
    this.graphemes = graphemes;
    this.#cps = cps;
    if (!(cps > 0)) this.#shown = graphemes.length;
  }

  /** Graphemes shown now. */
  get shown(): number {
    return this.#shown;
  }

  /** True once the whole line shows. */
  get done(): boolean {
    return this.#shown >= this.graphemes.length;
  }

  /** Advances by `deltaS` of real time (`instant`: the whole line) and returns the shown count. */
  step(deltaS: number, instant: boolean): number {
    if (this.done) return this.#shown;
    if (instant) return this.skip();
    this.#elapsed += Math.max(0, deltaS);
    this.#shown = Math.min(this.graphemes.length, Math.floor(this.#elapsed * this.#cps + 1e-9));
    return this.#shown;
  }

  /** Shows the whole line; returns the shown count. */
  skip(): number {
    this.#shown = this.graphemes.length;
    return this.#shown;
  }
}

/** Options of {@link typewriter}. */
export interface TypewriterOptions {
  /** The line, already localized. */
  readonly text: string;
  /** Characters per second (default {@link TYPEWRITER_CPS}). */
  readonly charactersPerSecond?: number;
  /** Bound Value label prefix (default "typewriter"). */
  readonly label?: string;
  /** Called once in the write pass that shows the whole line. */
  onDone?(): void;
}

/** A typing line (see the module doc). */
export interface TypewriterWidget {
  /** `<p class="toy-typewriter">` with the live region and the typed text. */
  readonly element: UiElement;
  /** True once the whole line shows. */
  readonly done: boolean;
  /** Shows the whole line now (written in the next write pass). */
  skip(): void;
  /** Stops typing; the element stays where it is mounted. */
  dispose(): void;
}

/** Creates a typing line on the runtime's document (the runtime must have one). */
export function typewriter(ui: UiRuntime, options: TypewriterOptions): TypewriterWidget {
  const document = ui.document;
  if (document === null) throw new Error("typewriter needs a document");
  const label = options.label ?? "typewriter";
  const writer = new Typewriter(
    graphemesOf(options.text, ui.localization.locale),
    options.charactersPerSecond,
  );
  const element = document.createElement("p");
  element.setAttribute("class", "toy-text toy-typewriter");
  const live = document.createElement("span");
  live.setAttribute("class", "toy-visually-hidden");
  live.setAttribute("aria-live", "polite");
  live.append(document.createTextNode(options.text));
  const typed = document.createElement("span");
  typed.setAttribute("class", "toy-typewriter__typed");
  typed.setAttribute("aria-hidden", "true");
  const shownNode: UiText = document.createTextNode("");
  const rest = document.createElement("span");
  rest.setAttribute("class", "toy-typewriter__rest");
  const restNode: UiText = document.createTextNode(options.text);
  rest.append(restNode);
  typed.append(shownNode, rest);
  element.append(live, typed);

  let skipRequested = false;
  let doneReported = false;
  let bound = false;
  const shown = ui.bind((world) => {
    // The evaluation at bind time starts the line; the previous Frame's time is not its own.
    if (!bound) {
      bound = true;
      return ui.reduceMotion ? writer.skip() : writer.shown;
    }
    const delta = world.resource("time").realDelta;
    const instant = skipRequested || ui.reduceMotion || delta <= 0;
    return writer.step(delta, instant);
  }, { label: `${label}.shown` });
  const write = (count: number) => {
    shownNode.data = writer.graphemes.slice(0, count).join("");
    restNode.data = writer.graphemes.slice(count).join("");
    if (count >= writer.graphemes.length && !doneReported) {
      doneReported = true;
      element.setAttribute("data-toy-typed", "true");
      options.onDone?.();
    }
  };
  shown.watch((count) => write(count));
  if (writer.done) write(writer.graphemes.length);
  return {
    element,
    get done() {
      return writer.done;
    },
    skip() {
      skipRequested = true;
    },
    dispose() {
      shown.dispose();
    },
  };
}
