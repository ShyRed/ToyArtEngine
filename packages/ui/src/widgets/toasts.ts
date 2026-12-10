/**
 * Toasts (UI-12, M05 contract §12.2): `ui.toasts.show` queues a short notification. At most three
 * are visible (FIFO queue behind them); each stays for `max(durationS, 1 s + 0.06 s × characters)`
 * of real time, its timer paused while the pointer hovers it or focus is inside the toast layer.
 * Timers advance by `time.realDelta` in the flush, so toasts expire during pauses and Tick Holds
 * (tests use `game.advance`). Each toast is announced once through `ui.announce` (danger:
 * assertive) when it becomes visible; toasts never take focus and push no Binding Context.
 * Headless without a document the queue and timers still run (no DOM).
 *
 * Since M18 (A11Y-02, §13.2) a toned toast also shows an icon in front of its text, so its tone
 * never relies on the colour of its edge alone. The icon is decorative (`aria-hidden`): the
 * announcement is the text.
 *
 * Toasts v2 (UI-24, M22 §15.3): every kind has an icon from the sprite (`<toy-icon>`:
 * `check-circle`, `alert-triangle`, `x-circle`, and `info` for the kind `info`), a toast enters
 * from the slot edge (transform and opacity, `toasts_css.ts`), a progress line shows the time
 * left (a CSS animation over the toast's duration, paused with its timer through
 * `data-toy-paused`), and while toasts wait behind the three visible ones a "+n" chip
 * (`.toy-toast-more`, `aria-hidden`) follows them.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import type { UiFramePart } from "../bindings/flush.ts";
import type { UiElement } from "../dom/ui_dom.ts";
import type { IconName } from "../icons/icon_names.g.ts";
import type { MessageArgs } from "../localization/message_format.ts";
import { uiErrors } from "../ui_errors.ts";
import type { UiPartDeps } from "../ui_runtime.ts";
import { ensureToastsCss } from "./toasts_css.ts";
import { widgetIcon } from "./widget_icon.ts";

/** Options of ui.toasts.show. */
export interface ToastOptions {
  /** Literal text. Exactly one of `text` and `key` (TAE9405 for both or neither). */
  readonly text?: string;
  /** String Table key of the text (formatted with `args`). Exactly one of `text` and `key`. */
  readonly key?: string;
  /** Arguments of the `key` message. */
  readonly args?: MessageArgs;
  /** Default "info"; "danger" toasts are announced assertively. */
  readonly kind?: "info" | "success" | "warning" | "danger";
  /** Minimum seconds visible (real time). Default 3 (TUNED); see the length rule. */
  readonly durationS?: number;
}

/** A shown toast. */
export interface ToastHandle {
  /** Removes the toast now (or drops it from the queue). */
  dismiss(): void;
  /** Resolves once the toast is gone. */
  readonly closed: Promise<void>;
}

/** `ui.toasts`. */
export interface UiToasts {
  /** Shows a toast (queued while the visible maximum is reached) and announces it. */
  show(options: ToastOptions): ToastHandle;
  /** Visible plus queued toasts. */
  readonly count: number;
  /** Removes every visible and queued toast. */
  clear(): void;
}

/** The toasts part. */
export interface UiToastsPart extends UiFramePart {
  readonly toasts: UiToasts;
}

/** Most toasts visible at once (TUNED). */
export const MAX_VISIBLE_TOASTS = 3;
/** Default minimum seconds visible (TUNED). */
export const TOAST_DEFAULT_S = 3;
/** Length rule: base seconds plus seconds per character (TUNED, WCAG 2.2.1). */
const TOAST_BASE_S = 1;
const TOAST_PER_CHARACTER_S = 0.06;

/** The sprite icon of each toast kind (I5: a second cue besides the colour; M22 §15.3). */
export const TOAST_ICONS: Readonly<Record<"info" | "success" | "warning" | "danger", IconName>> =
  Object.freeze({
    info: "info",
    success: "check-circle",
    warning: "alert-triangle",
    danger: "x-circle",
  });

/** The "+n" chip of `queued` waiting toasts: a number, the same in every language. */
function queuedChipText(queued: number): string {
  return `+${queued}`;
}

/** Seconds a toast with `text` stays visible. */
export function toastDuration(text: string, durationS = TOAST_DEFAULT_S): number {
  return Math.max(durationS, TOAST_BASE_S + TOAST_PER_CHARACTER_S * [...text].length);
}

interface Toast {
  readonly text: string;
  readonly key: string | null;
  readonly kind: "info" | "success" | "warning" | "danger";
  readonly duration: number;
  readonly resolve: () => void;
  shownFor: number;
  visible: boolean;
  /** Became visible in this flush: build and announce in the write pass. */
  entering: boolean;
  dismissed: boolean;
  hovered: boolean;
  /** The pause written to `data-toy-paused` (the progress line stops with the timer). */
  paused: boolean;
  element: UiElement | null;
  unmount: (() => void) | null;
}

/** Problems of the options (exactly one of text/key, non-negative duration). */
function validate(options: ToastOptions): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if ((options.text === undefined) === (options.key === undefined)) {
    problems.push({ path: "text", message: "exactly one of text and key" });
  }
  const duration = options.durationS;
  if (duration !== undefined && !(Number.isFinite(duration) && duration >= 0)) {
    problems.push({ path: "durationS", message: "a duration of 0 seconds or more" });
  }
  return problems;
}

/** Creates the toasts part of one runtime. */
export function createToasts(deps: UiPartDeps): UiToastsPart {
  const toasts: Toast[] = [];
  let focusInside = false;
  /** The "+n" chip and its unmount, and the queued count it shows (0: not mounted). */
  let more: UiElement | null = null;
  let unmountMore: (() => void) | null = null;
  let shownMore = 0;

  const build = (toast: Toast) => {
    const document = deps.document;
    if (document === null || !deps.overlay.attached) return;
    ensureToastsCss(deps.ui);
    const kind = toast.kind === "info" ? "" : ` toy-toast--${toast.kind}`;
    const element = document.createElement("div");
    element.setAttribute("class", `toy-toast toy-panel${kind}`);
    element.setAttribute("data-toy-toast", toast.kind);
    element.style.setProperty("--toy-toast-duration", `${toast.duration}s`);
    element.append(widgetIcon(document, TOAST_ICONS[toast.kind], "toy-toast__icon"));
    const text = document.createElement("span");
    text.setAttribute("class", "toy-text");
    if (toast.key !== null) text.setAttribute("data-toy-text", toast.key);
    text.append(toast.text);
    element.append(text);
    const progress = document.createElement("span");
    progress.setAttribute("class", "toy-toast__progress");
    progress.setAttribute("aria-hidden", "true");
    element.append(progress);
    element.addEventListener("pointerenter", () => (toast.hovered = true));
    element.addEventListener("pointerleave", () => (toast.hovered = false));
    toast.element = element;
    toast.unmount = deps.ui.mount("toast", element);
  };
  /** Shows, updates or removes the "+n" chip for `queued` waiting toasts. */
  const writeMore = (queued: number) => {
    if (queued === shownMore) return;
    const document = deps.document;
    if (document === null || !deps.overlay.attached) return;
    shownMore = queued;
    if (queued === 0) {
      unmountMore?.();
      unmountMore = null;
      more = null;
      return;
    }
    if (more === null) {
      more = document.createElement("div");
      more.setAttribute("class", "toy-toast-more");
      more.setAttribute("aria-hidden", "true");
      unmountMore = deps.ui.mount("toast", more, { order: 1 });
    }
    more.textContent = queuedChipText(queued);
  };
  const remove = (toast: Toast) => {
    const index = toasts.indexOf(toast);
    if (index >= 0) toasts.splice(index, 1);
    toast.unmount?.();
    toast.unmount = null;
    toast.element = null;
    toast.resolve();
  };
  /** Makes queued toasts visible while fewer than three are. */
  const promote = () => {
    let visible = 0;
    for (let i = 0; i < toasts.length; i++) {
      const toast = toasts[i];
      if (toast.dismissed) continue;
      if (!toast.visible && visible < MAX_VISIBLE_TOASTS) {
        toast.visible = true;
        toast.entering = true;
      }
      if (toast.visible) visible += 1;
    }
  };

  const api: UiToasts = {
    show(options) {
      const problems = validate(options);
      if (problems.length > 0) {
        throw uiErrors.invalidUiArguments({ site: "ui.toasts.show" }, problems);
      }
      const text = options.text ?? deps.ui.localization.t(options.key!, options.args);
      let resolve!: () => void;
      const closed = new Promise<void>((done) => (resolve = done));
      const toast: Toast = {
        text,
        key: options.key !== undefined && options.args === undefined ? options.key : null,
        kind: options.kind ?? "info",
        duration: toastDuration(text, options.durationS),
        resolve,
        shownFor: 0,
        visible: false,
        entering: false,
        dismissed: false,
        hovered: false,
        paused: false,
        element: null,
        unmount: null,
      };
      toasts.push(toast);
      return {
        dismiss() {
          if (toast.dismissed || !toasts.includes(toast)) return;
          toast.dismissed = true;
          if (!toast.visible) remove(toast);
        },
        closed,
      };
    },
    get count() {
      return toasts.length;
    },
    clear() {
      for (const toast of [...toasts]) {
        toast.dismissed = true;
        if (!toast.visible) remove(toast);
      }
    },
  };

  return {
    toasts: api,
    evaluate(frame) {
      for (let i = 0; i < toasts.length; i++) {
        const toast = toasts[i];
        if (!toast.visible || toast.dismissed) continue;
        if (toast.hovered || focusInside) continue;
        toast.shownFor += frame.realDelta;
        if (toast.shownFor + 1e-9 >= toast.duration) toast.dismissed = true;
      }
    },
    read() {
      const layer = deps.overlay.layer("toast");
      const active = deps.document?.activeElement ?? null;
      focusInside = layer !== null && active !== null && layer.contains(active);
    },
    write() {
      // Index loops, no copies: the write pass allocates nothing while no toast changes (I14).
      for (let i = toasts.length - 1; i >= 0; i--) {
        const toast = toasts[i];
        if (toast.dismissed && toast.visible) remove(toast);
      }
      promote();
      let queued = 0;
      for (let i = 0; i < toasts.length; i++) {
        const toast = toasts[i];
        if (!toast.visible) {
          if (!toast.dismissed) queued += 1;
          continue;
        }
        const paused = toast.hovered || focusInside;
        if (toast.element !== null && paused !== toast.paused) {
          toast.paused = paused;
          toast.element.setAttribute("data-toy-paused", String(paused));
        }
        if (!toast.entering) continue;
        toast.entering = false;
        build(toast);
        deps.ui.announce(toast.text, { assertive: toast.kind === "danger" });
      }
      writeMore(queued);
    },
    dispose() {
      for (const toast of [...toasts]) remove(toast);
      writeMore(0);
    },
  };
}
