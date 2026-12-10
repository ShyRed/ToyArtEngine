/**
 * UI sound events (UI-24, M22 contract §15.3): `ui.sounds.on(listener)` hears `move` (focus moved
 * by menu navigation or a value control stepped), `confirm` (a control inside a Screen activated,
 * by pointer, keyboard or gamepad), `back` (menuBack), `open` (a modal Screen pushed) and `close`
 * (the top modal Screen closed).
 *
 * `@toyart/ui` never imports audio: it only emits these events, and the engine's glue
 * (`packages/engine/src/audio/audio_ui_sounds.ts`) plays the Audio Feel roles for them. The emit
 * side is a symbol-keyed method on the `ui.sounds` object, reached through {@link emitUiSound}, so
 * Game code sees only `on`. Nothing is module-global: every runtime owns its emitter.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import type { UiBaseElement } from "./dom/ui_dom.ts";

/** What a UI sound marks (§15.3). */
export type UiSoundEvent = "move" | "confirm" | "back" | "open" | "close";

/** Every UI sound event, in contract order. */
export const UI_SOUND_EVENTS: readonly UiSoundEvent[] = /* @__PURE__ */ Object.freeze([
  "move",
  "confirm",
  "back",
  "open",
  "close",
]);

/** `ui.sounds`: subscribe to UI sound events. */
export interface UiSounds {
  /**
   * Calls `listener` for every UI sound event (focus moved by navigation, a control activated,
   * back pressed, a Screen pushed or popped). Returns the unsubscribe.
   */
  on(listener: (event: UiSoundEvent) => void): () => void;
}

/** The key of the emit method on a runtime's `ui.sounds` (a constant, not state). */
const EMIT: unique symbol = Symbol("toyart.ui.soundsEmit");

/** A `ui.sounds` object with its emitter (inside `@toyart/ui` only). */
export interface UiSoundsWithEmitter extends UiSounds {
  readonly [EMIT]: (event: UiSoundEvent) => void;
}

/** Controls whose click is a `confirm` (inside a Screen). */
const CONTROL_SELECTOR =
  'button, [role="button"], [role="menuitem"], [role="tab"], [role="switch"], [role="option"], a[href]';

const log = getLogger("ui");

/** Creates the `ui.sounds` object of one runtime. */
export function createUiSounds(): UiSoundsWithEmitter {
  const listeners: ((event: UiSoundEvent) => void)[] = [];
  return {
    on(listener) {
      listeners.push(listener);
      return () => {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
      };
    },
    [EMIT](event) {
      // Index loop over the live array: a listener that unsubscribes while called is fine.
      for (let i = 0; i < listeners.length; i++) {
        try {
          listeners[i](event);
        } catch (error) {
          // A broken listener never breaks menu navigation.
          log.warn(`ui.sounds listener failed on "${event}": ${String(error)}`);
        }
      }
    },
  };
}

/** Emits `event` on `ui.sounds` (a no-op for a test double without the emitter). */
export function emitUiSound(ui: { readonly sounds?: UiSounds }, event: UiSoundEvent): void {
  const sounds = ui.sounds as Partial<UiSoundsWithEmitter> | undefined;
  sounds?.[EMIT]?.(event);
}

/**
 * Listens on the Overlay root for clicks on a control inside a Screen (`.toy-screen`) and emits
 * `confirm`. Menu navigation activates controls through `click()`, so pointer, keyboard and gamepad
 * activations all pass here exactly once. Returns the remover.
 */
export function listenForUiConfirm(
  root: UiBaseElement,
  sounds: UiSoundsWithEmitter,
): () => void {
  const onClick = (event: Event) => {
    const target = event.target as unknown as UiBaseElement | null;
    if (target === null || typeof target.closest !== "function") return;
    const control = target.closest(CONTROL_SELECTOR);
    if (control === null || control.closest(".toy-screen") === null) return;
    if (control.getAttribute("aria-disabled") === "true" || control.hasAttribute("disabled")) {
      return;
    }
    sounds[EMIT]("confirm");
  };
  root.addEventListener("click", onClick);
  return () => root.removeEventListener("click", onClick);
}
