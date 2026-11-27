/**
 * Keyboard adapter (INP-01): keydown/keyup by KeyboardEvent.code; blur releases everything. No
 * top-level DOM access: it listens on DeviceTargets so tests can pass fakes.
 *
 * @module
 */

import type { InputRuntime } from "../input_state.ts";
import type { EventTargetLike } from "./device_targets.ts";

/** The part of a KeyboardEvent the adapter reads. */
interface KeyEventLike {
  readonly code: string;
  readonly repeat?: boolean;
  readonly target?: unknown;
  preventDefault(): void;
}

/**
 * True for text fields and other editable elements. Keys typed there belong to the field, not to
 * the Game (an Overlay form must not make the toy jump).
 */
export function isEditableTarget(target: unknown): boolean {
  if (typeof target !== "object" || target === null) return false;
  const element = target as { readonly tagName?: unknown; readonly isContentEditable?: unknown };
  if (element.isContentEditable === true) return true;
  const tag = typeof element.tagName === "string" ? element.tagName.toUpperCase() : "";
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/**
 * Listen for keys on `target` (the window). Bound keys call preventDefault so Space and the arrows
 * do not scroll the page. Returns the detach function.
 */
export function attachKeyboard(input: InputRuntime, target: EventTargetLike): () => void {
  const onKeyDown = (event: Event): void => {
    const key = event as unknown as KeyEventLike;
    if (isEditableTarget(key.target)) return;
    input.noteDevice("keyboardMouse");
    if (!input.hasButton(key.code)) return;
    key.preventDefault();
    if (key.repeat === true) return;
    input.setButton(key.code, true);
  };
  const onKeyUp = (event: Event): void => {
    const key = event as unknown as KeyEventLike;
    if (!input.hasButton(key.code)) return;
    if (!isEditableTarget(key.target)) key.preventDefault();
    input.setButton(key.code, false);
  };
  const onBlur = (): void => {
    input.releaseNonGamepadButtons();
  };
  target.addEventListener("keydown", onKeyDown);
  target.addEventListener("keyup", onKeyUp);
  target.addEventListener("blur", onBlur);
  return () => {
    target.removeEventListener("keydown", onKeyDown);
    target.removeEventListener("keyup", onKeyUp);
    target.removeEventListener("blur", onBlur);
  };
}
