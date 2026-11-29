/**
 * Speech bubbles (UI-06, M05 contract §7.3): `ui.speech(entity, options)` shows a `.toy-bubble`
 * anchored over the Entity (`align: "bottom-center"`, `clamp: true`) whose text a typewriter
 * reveals by grapheme clusters (`Intl.Segmenter` with the resolved locale) at
 * `charactersPerSecond` of real time, writing the revealed prefix at most once per flush. The
 * unrevealed rest is in the bubble from the start, in a `visibility: hidden` span, so the anchor
 * measures the final size once and lines never reflow while the text types. The
 * visible bubble is `aria-hidden`; the full text goes once to `ui.announce` when it opens. After
 * the full text has been shown for `holdSeconds` the bubble closes (null keeps it until
 * dismissed). Reduced motion shows everything at once. A despawned Entity closes its bubble.
 *
 * @module
 */

import type { Entity, ValidationProblem, Vec3 } from "@toyart/core";
import type { Anchor } from "../anchors/anchors.ts";
import type { UiElement, UiText } from "../dom/ui_dom.ts";
import type { MessageArgs } from "../localization/message_format.ts";
import { uiErrors } from "../ui_errors.ts";
import type { UiPartDeps } from "../ui_runtime.ts";

/** Options of ui.speech. */
export interface SpeechOptions {
  /** Literal text, or a String Table key with arguments. Exactly one of text/key (TAE9405 otherwise). */
  readonly text?: string;
  /** String Table key of the text, formatted with `args` once when the bubble opens. Exactly one of text/key. */
  readonly key?: string;
  /** Arguments of the `key` message. */
  readonly args?: MessageArgs;
  /** Characters per second of the typewriter; 0 shows everything at once. Default 40 (TUNED). */
  readonly charactersPerSecond?: number;
  /** Seconds the full text stays before the bubble closes; null keeps it until dismissed. Default 3. */
  readonly holdSeconds?: number | null;
  readonly offset?: Readonly<Vec3>;
}

/** A shown speech bubble. */
export interface SpeechHandle {
  /** True once every character is shown. */
  readonly revealed: boolean;
  /** Shows the rest of the text at once. */
  skip(): void;
  dismiss(): void;
  /** Resolves when the bubble is gone. */
  readonly closed: Promise<void>;
}

/** Default typewriter speed (TUNED). */
export const SPEECH_CHARACTERS_PER_SECOND = 40;
/** Default seconds the full text stays (TUNED). */
export const SPEECH_HOLD_S = 3;

/** One open bubble. */
interface Bubble {
  readonly entity: Entity;
  readonly graphemes: readonly string[];
  readonly charactersPerSecond: number;
  readonly holdSeconds: number | null;
  readonly resolve: () => void;
  elapsed: number;
  /** Graphemes revealed (evaluate pass) and written (write pass). */
  shown: number;
  written: number;
  heldFor: number;
  closing: boolean;
  element: UiElement | null;
  textNode: UiText | null;
  /** The not yet revealed rest, laid out but invisible. */
  restNode: UiText | null;
  anchor: Anchor | null;
}

/** The bubbles of one runtime (composed into the dialogs part). */
export interface UiSpeechBubbles {
  show(entity: Entity, options: SpeechOptions): SpeechHandle;
  /** Evaluate pass (the Frame info is passed whole: a double argument would be boxed, I14). */
  evaluate(frame: { readonly realDelta: number }): void;
  write(): void;
  dispose(): void;
}

/** Problems of the options. */
function validate(options: SpeechOptions): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if ((options.text === undefined) === (options.key === undefined)) {
    problems.push({ path: "text", message: "exactly one of text and key" });
  }
  const speed = options.charactersPerSecond;
  if (speed !== undefined && !(Number.isFinite(speed) && speed >= 0)) {
    problems.push({ path: "charactersPerSecond", message: "0 or more characters per second" });
  }
  const hold = options.holdSeconds;
  if (hold !== undefined && hold !== null && !(Number.isFinite(hold) && hold >= 0)) {
    problems.push({ path: "holdSeconds", message: "0 or more seconds, or null" });
  }
  return problems;
}

/** Creates the speech bubbles of one runtime. */
export function createSpeechBubbles(deps: UiPartDeps): UiSpeechBubbles {
  const bubbles: Bubble[] = [];

  const graphemesOf = (text: string): string[] => {
    const segmenter = new Intl.Segmenter(deps.ui.localization.locale, { granularity: "grapheme" });
    return Array.from(segmenter.segment(text), (segment) => segment.segment);
  };
  const build = (bubble: Bubble, offset: Readonly<Vec3> | undefined) => {
    const document = deps.document;
    if (document === null || !deps.overlay.attached) return;
    const element = document.createElement("div");
    element.setAttribute("class", "toy-bubble toy-panel toy-text");
    element.setAttribute("aria-hidden", "true");
    const textNode = document.createTextNode(bubble.graphemes.slice(0, bubble.written).join(""));
    const rest = document.createElement("span");
    rest.style.setProperty("visibility", "hidden");
    const restNode = document.createTextNode(bubble.graphemes.slice(bubble.written).join(""));
    rest.append(restNode);
    element.append(textNode, rest);
    bubble.element = element;
    bubble.textNode = textNode;
    bubble.restNode = restNode;
    bubble.anchor = deps.ui.anchor(element, {
      entity: bubble.entity,
      align: "bottom-center",
      clamp: true,
      ...(offset === undefined ? {} : { offset }),
    });
  };
  const close = (bubble: Bubble) => {
    const index = bubbles.indexOf(bubble);
    if (index < 0) return;
    bubbles.splice(index, 1);
    bubble.anchor?.dispose();
    bubble.element?.remove();
    bubble.anchor = null;
    bubble.element = null;
    bubble.resolve();
  };

  return {
    show(entity, options) {
      const problems = validate(options);
      if (problems.length > 0) throw uiErrors.invalidUiArguments({ site: "ui.speech" }, problems);
      const text = options.text ?? deps.ui.localization.t(options.key!, options.args);
      const speed = deps.ui.reduceMotion
        ? 0
        : options.charactersPerSecond ?? SPEECH_CHARACTERS_PER_SECOND;
      let resolve!: () => void;
      const closed = new Promise<void>((done) => (resolve = done));
      const graphemes = graphemesOf(text);
      const bubble: Bubble = {
        entity,
        graphemes,
        charactersPerSecond: speed,
        holdSeconds: options.holdSeconds === undefined ? SPEECH_HOLD_S : options.holdSeconds,
        resolve,
        elapsed: 0,
        shown: speed === 0 ? graphemes.length : 0,
        written: 0, // the text node starts empty
        heldFor: 0,
        closing: false,
        element: null,
        textNode: null,
        restNode: null,
        anchor: null,
      };
      bubbles.push(bubble);
      build(bubble, options.offset);
      deps.ui.announce(text);
      return {
        get revealed() {
          return bubble.shown >= bubble.graphemes.length;
        },
        skip() {
          bubble.shown = bubble.graphemes.length;
        },
        dismiss() {
          bubble.closing = true;
        },
        closed,
      };
    },
    evaluate(frame) {
      const realDelta = frame.realDelta;
      for (let i = 0; i < bubbles.length; i++) {
        const bubble = bubbles[i];
        if (!deps.world.isAlive(bubble.entity)) bubble.closing = true;
        if (bubble.closing) continue;
        const total = bubble.graphemes.length;
        if (bubble.shown < total) {
          bubble.elapsed += realDelta;
          const reveal = Math.floor(bubble.elapsed * bubble.charactersPerSecond + 1e-9);
          bubble.shown = Math.min(total, Math.max(bubble.shown, reveal));
        } else if (bubble.holdSeconds !== null) {
          bubble.heldFor += realDelta;
          if (bubble.heldFor + 1e-9 >= bubble.holdSeconds) bubble.closing = true;
        }
      }
    },
    write() {
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const bubble = bubbles[i];
        if (bubble.closing) {
          close(bubble);
          continue;
        }
        if (bubble.shown === bubble.written || bubble.textNode === null) continue;
        bubble.written = bubble.shown;
        bubble.textNode.data = bubble.graphemes.slice(0, bubble.shown).join("");
        if (bubble.restNode !== null) {
          bubble.restNode.data = bubble.graphemes.slice(bubble.shown).join("");
        }
      }
    },
    dispose() {
      for (const bubble of [...bubbles]) close(bubble);
    },
  };
}
