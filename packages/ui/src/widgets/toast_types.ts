/**
 * The eager part of toasts (UI-12, M05 contract §12.2; M22 §2.3): the option and handle types, the
 * icon of each kind and the option check, which `ui.toasts.show` runs at the call site (TAE9405) even before the toast
 * code (`toasts.ts`) has loaded.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import type { UiFramePart } from "../bindings/flush.ts";
import type { IconName } from "../icons/icon_names.g.ts";
import type { MessageArgs } from "../localization/message_format.ts";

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

/** The sprite icon of each toast kind (I5: a second cue besides the colour; M22 §15.3). */
export const TOAST_ICONS: Readonly<Record<"info" | "success" | "warning" | "danger", IconName>> =
  /* @__PURE__ */ Object.freeze({
    info: "info",
    success: "check-circle",
    warning: "alert-triangle",
    danger: "x-circle",
  });

/** Problems of the options (exactly one of text/key, non-negative duration). */
export function toastProblems(options: ToastOptions): ValidationProblem[] {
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
