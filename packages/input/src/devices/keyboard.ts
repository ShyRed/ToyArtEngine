/**
 * Keyboard adapter (INP-01, INP-13): keydown/keyup by KeyboardEvent.code on the window. No
 * top-level DOM access: it listens on DeviceTargets so tests can pass fakes.
 *
 * **Who owns a keydown** (M05 contract §8.7), in this order:
 *
 * 1. a reserved dev key (`input.bindings.reserve`, e.g. Backquote, F2, F3, F4) → the engine,
 *    wherever focus is (no Action, no `preventDefault`);
 * 2. a target inside the Game's dev layer → the element (console input, panel sliders, selects);
 * 3. a target inside the Game's modal (menu) layer → the element only for text entry
 *    ({@link isTextEntryTarget}); range, checkbox and button inputs there stay navigable by menu
 *    Actions;
 * 4. any other target → the element when {@link isEditableTarget} (the M01 rule for host-page and
 *    editor form controls); otherwise the Game (body, document, canvas).
 *
 * Since M08 (§16.1) a keydown with modifiers held also presses the chord control
 * (`"Control+KeyZ"`, `shortcut.ts`) when some Binding reads it; its keyup releases it. The plain key
 * is reported as before, so unprefixed Bindings keep their M05 behaviour.
 *
 * Bound keys are `preventDefault`ed only when an active Binding Context binds them. A `focusin` on
 * an element the Game does not own calls `input.releaseAll()`; window blur and a hidden page set
 * keys and mouse buttons up (`releaseForBlur`) and cancel a pending capture. While `captureNext`
 * waits, keys go to the capture (its resolving or cancelling event is `preventDefault`ed) and window
 * pointer downs outside the capture's target cancel it.
 *
 * @module
 */

import type { InputRuntime } from "../input_runtime.ts";
import type { CapturePointerEvent } from "../bindings/capture.ts";
import {
  eventModifiers,
  formatShortcut,
  type KeyEventLike as ShortcutKeyEvent,
} from "../bindings/shortcut.ts";
import { isKeyCode } from "../key_codes.ts";
import { type EventTargetLike, isTextEntryTarget, type KeyboardScope } from "./device_targets.ts";

/** The part of a KeyboardEvent the adapter reads. */
interface KeyEventLike {
  readonly code: string;
  readonly repeat?: boolean;
  readonly target?: unknown;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  readonly metaKey?: boolean;
  preventDefault(): void;
}

/** Keyboard adapter options. */
export interface KeyboardAdapterOptions {
  /** This Game's modal and dev layers (M05 §8.7). Absent: the M01 rule everywhere. */
  readonly scope?: KeyboardScope;
  /**
   * Whether this Input reads key downs right now (M20 §3.3: only Local Players with a keyboard
   * device do). Key ups always go through, so nothing stays held. Default: always.
   */
  readonly accept?: () => boolean;
}

/**
 * True for text fields and other editable elements: any `input`, `textarea`, `select` or
 * contentEditable. Unchanged M01 rule: keys typed there belong to the field, not to the Game (an
 * Overlay form must not make the toy jump).
 */
export function isEditableTarget(target: unknown): boolean {
  if (typeof target !== "object" || target === null) return false;
  const element = target as { readonly tagName?: unknown; readonly isContentEditable?: unknown };
  if (element.isContentEditable === true) return true;
  const tag = typeof element.tagName === "string" ? element.tagName.toUpperCase() : "";
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/** True when `layer` exists and contains `target` (a node; anything else is never inside). */
function inside(layer: Element | null, target: unknown): boolean {
  if (layer === null || typeof target !== "object" || target === null) return false;
  return layer === target || layer.contains(target as Node);
}

/** True when the Game owns keys typed while `target` has focus (rows 2–4 of the table above). */
export function gameOwnsKeys(target: unknown, scope: KeyboardScope | undefined): boolean {
  if (scope !== undefined) {
    if (inside(scope.devLayer(), target)) return false;
    if (inside(scope.menuLayer(), target)) return !isTextEntryTarget(target);
  }
  return !isEditableTarget(target);
}

/** The modifier mask of a key event (missing flags read as up; allocation-free). */
function modifiersOf(key: KeyEventLike): number {
  return eventModifiers(key as ShortcutKeyEvent);
}

/**
 * Listen for keys, focus, blur, page visibility and (for captures) pointer downs on `target` (the
 * window). Returns the detach function.
 */
export function attachKeyboard(
  input: InputRuntime,
  target: EventTargetLike,
  options: KeyboardAdapterOptions = {},
): () => void {
  const scope = options.scope;
  const accept = options.accept;
  /** Key code -> the modifier chord control (`"Control+KeyZ"`) its keydown pressed (M08 §16.1). */
  const chords = new Map<string, string>();
  const onKeyDown = (event: Event): void => {
    const key = event as unknown as KeyEventLike;
    const code = key.code;
    if (input.bindings.reserved.has(code)) return;
    if (accept !== undefined && !accept()) return;
    const repeat = key.repeat === true;
    const capture = input.capture;
    if (capture !== null) {
      input.noteDevice("keyboardMouse");
      // Track the key first: when the capture ends (and releases `blocked`) it is suppressed.
      if (!repeat) input.setButton(code, true);
      if (capture.keyDown(code, repeat, key.ctrlKey === undefined ? undefined : modifiersOf(key))) {
        key.preventDefault();
      }
      return;
    }
    if (!gameOwnsKeys(key.target, scope)) return;
    input.noteDevice("keyboardMouse");
    pressChord(key, repeat);
    if (!input.hasButton(code)) return;
    if (input.isRouted(code)) key.preventDefault();
    if (repeat) return;
    input.setButton(code, true);
  };
  /** A key down with modifiers held presses the chord control when some Binding reads it. */
  const pressChord = (key: KeyEventLike, repeat: boolean): void => {
    const modifiers = modifiersOf(key);
    if (modifiers === 0 || !isKeyCode(key.code)) return;
    const chord = formatShortcut(modifiers, key.code);
    if (!input.hasButton(chord)) return;
    if (input.isRouted(chord)) key.preventDefault();
    if (repeat) return;
    chords.set(key.code, chord);
    input.setButton(chord, true);
  };
  const onKeyUp = (event: Event): void => {
    const key = event as unknown as KeyEventLike;
    const code = key.code;
    if (input.capture?.keyUp(code) === true) key.preventDefault();
    const chord = chords.get(code);
    if (chord !== undefined) {
      chords.delete(code);
      if (input.isRouted(chord) && gameOwnsKeys(key.target, scope)) key.preventDefault();
      input.setButton(chord, false);
    }
    if (!input.hasButton(code)) return;
    if (input.isRouted(code) && gameOwnsKeys(key.target, scope)) key.preventDefault();
    input.setButton(code, false);
  };
  const onFocusIn = (event: Event): void => {
    if (gameOwnsKeys(event.target, scope)) return;
    // Focus moved by Tick code cannot change routing mid-Tick (TAE3017); it is rare and harmless.
    if (input.routingChangeAllowed()) input.releaseAll();
  };
  const onBlur = (): void => {
    input.releaseForBlur();
  };
  const onVisibilityChange = (event: Event): void => {
    const document = event.target as { readonly visibilityState?: string } | null;
    if (document?.visibilityState === "hidden") input.releaseForBlur();
  };
  const onPointerDown = (event: Event): void => {
    input.capture?.pointerDownElsewhere(event as unknown as CapturePointerEvent);
  };
  const listeners: readonly (readonly [string, (event: Event) => void])[] = [
    ["keydown", onKeyDown],
    ["keyup", onKeyUp],
    ["focusin", onFocusIn],
    ["blur", onBlur],
    ["visibilitychange", onVisibilityChange],
    ["pointerdown", onPointerDown],
  ];
  for (const [type, listener] of listeners) target.addEventListener(type, listener);
  return () => {
    for (const [type, listener] of listeners) target.removeEventListener(type, listener);
  };
}
