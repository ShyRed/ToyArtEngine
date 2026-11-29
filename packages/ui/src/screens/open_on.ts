/**
 * `ui.screens.openOn` registrations (M05 contract §11.2): a Screen opened by an Action's `pressed`
 * edge (read in `ui.navigation`), by a pointer-lock exit the Player caused, by leaving fullscreen
 * or (opt-in) by window blur, plus the touch pause button. The Screens part decides whether a
 * trigger may open (empty stack or non-modal top) and does the push.
 *
 * @module
 */

import type { ActionName, Input } from "@toyart/input";
import type { ScreenDefinition } from "./define_screen.ts";

/** Options of openOn. */
export interface OpenOnOptions {
  /** Also open when this Game loses pointer lock the Player released (Escape under pointer lock never reaches the page). Default true. */
  readonly onPointerLockExit?: boolean;
  /** Also open when the document leaves fullscreen (browsers consume that Escape too). Default true. */
  readonly onFullscreenExit?: boolean;
  /** Also open when the window loses focus. Default false. */
  readonly onWindowBlur?: boolean;
  /** Mount the touch pause button (`.toy-pause-button` in `top-right`, shown on the touch device). Default true. */
  readonly touchButton?: boolean;
}

/** A source outside the Action that may open a Screen. */
export type OpenOnSource = "pointerLock" | "fullscreen" | "windowBlur";

/** One registration. */
export interface OpenOnTrigger {
  readonly action: ActionName;
  readonly screen: ScreenDefinition<void>;
  readonly onPointerLockExit: boolean;
  readonly onFullscreenExit: boolean;
  readonly onWindowBlur: boolean;
}

/** The registrations of one runtime, in registration order. */
export class OpenOnTriggers {
  readonly #triggers: OpenOnTrigger[] = [];

  /** Registers a trigger; returns its removal (idempotent). */
  add(action: ActionName, screen: ScreenDefinition<void>, options?: OpenOnOptions): () => void {
    const trigger: OpenOnTrigger = {
      action,
      screen,
      onPointerLockExit: options?.onPointerLockExit ?? true,
      onFullscreenExit: options?.onFullscreenExit ?? true,
      onWindowBlur: options?.onWindowBlur ?? false,
    };
    this.#triggers.push(trigger);
    return () => {
      const index = this.#triggers.indexOf(trigger);
      if (index >= 0) this.#triggers.splice(index, 1);
    };
  }

  /** The first trigger whose Action has a `pressed` edge in this Frame's view, or null. */
  pressed(input: Input): OpenOnTrigger | null {
    const triggers = this.#triggers;
    for (let i = 0; i < triggers.length; i++) {
      if (input.pressed(triggers[i].action)) return triggers[i];
    }
    return null;
  }

  /** The first trigger that opens on `source`, or null. */
  forSource(source: OpenOnSource): OpenOnTrigger | null {
    for (const trigger of this.#triggers) {
      if (source === "pointerLock" && trigger.onPointerLockExit) return trigger;
      if (source === "fullscreen" && trigger.onFullscreenExit) return trigger;
      if (source === "windowBlur" && trigger.onWindowBlur) return trigger;
    }
    return null;
  }

  /** Drops every registration. */
  clear(): void {
    this.#triggers.length = 0;
  }
}
