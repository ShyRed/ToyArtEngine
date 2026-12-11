/**
 * One Frame of `ui.navigation` (M05 contract §11.5): first the `openOn` triggers (only while the
 * stack is empty or its top is non-modal), then, when a modal Screen is on top, attached, its
 * Binding Context is active and no loading screen is visible: directions with hold-to-repeat,
 * `menuConfirm` (steps a Choice Stepper, else clicks the focused item after setting
 * `lastActivation`), and `menuBack` (the view's `onBack`, else a pop when dismissible).
 *
 * @module
 */

import type { Input } from "@toyart/input";
import type { UiDocument } from "../dom/ui_dom.ts";
import {
  focusedItem,
  isChoiceStepper,
  MenuRepeat,
  moveFocus,
  stepValueControl,
} from "./navigation.ts";
import type { UiSoundEvent } from "../ui_sounds.ts";
import type { OpenOnTrigger } from "./open_on.ts";
import type { ScreenEntry } from "./screen_entry.ts";

/** How the last menu activation happened. */
export type ActivationSource = "pointer" | "keyboard" | "gamepad";

/** What the navigator needs from the Screens part. */
export interface ScreenNavigatorDeps {
  readonly input: Input;
  /** The top Screen, or null. */
  top(): ScreenEntry | null;
  /** The document while the Overlay is attached, else null. */
  document(): UiDocument | null;
  /** True while the loading screen blocks menus. */
  blocked(): boolean;
  /** menuBack on the top Screen. */
  back(entry: ScreenEntry): void;
  /** The openOn trigger pressed this Frame when one may open, else null. */
  pressedTrigger(): OpenOnTrigger | null;
  /** The Input of the Player whose press `pressedTrigger` last found (M20 §5). */
  triggerInput(): Input;
  open(trigger: OpenOnTrigger): void;
  /** Emits a UI sound event on `ui.sounds` (M22 §15.3). */
  sound?(event: UiSoundEvent): void;
}

/** The navigation state of one runtime. */
export class ScreenNavigator {
  /** `ui.lastActivation`. */
  lastActivation: ActivationSource | null = null;
  readonly #deps: ScreenNavigatorDeps;
  readonly #repeat = new MenuRepeat();

  constructor(deps: ScreenNavigatorDeps) {
    this.#deps = deps;
  }

  /** Sets the hold-to-repeat delay and interval in seconds (settings v5, M22 §13.5). */
  setRepeatTiming(delayS: number, intervalS: number): void {
    this.#repeat.setTiming(delayS, intervalS);
  }

  /** Forgets a held direction (Screen changes). */
  reset(): void {
    this.#repeat.reset();
  }

  /** Runs one Frame of navigation. */
  frame(frame: { readonly realDelta: number }): void {
    const deps = this.#deps;
    const trigger = deps.pressedTrigger();
    if (trigger !== null) {
      this.lastActivation = this.#source(deps.triggerInput());
      deps.open(trigger);
      return;
    }
    const top = deps.top();
    const document = deps.document();
    if (
      top === null || !top.modal || top.root === null || top.state === "leaving" ||
      document === null || deps.blocked() || !deps.input.contexts.isActive(top.navigationContext)
    ) {
      this.#repeat.reset();
      return;
    }
    const repeat = this.#repeat;
    repeat.update(deps.input, frame);
    const direction = repeat.direction;
    if (direction !== null) {
      const focusedBefore = document.activeElement;
      let stepped = false;
      for (let i = 0; i < repeat.moves && deps.top() === top; i++) {
        const item = focusedItem(document, top.root);
        const horizontal = direction === "left" || direction === "right";
        if (horizontal && item !== null && stepValueControl(item, direction === "left" ? -1 : 1)) {
          stepped = true;
          continue;
        }
        moveFocus(top, item, direction);
      }
      // One `move` per Frame: focus moved or a value control stepped (§15.3).
      if (stepped || document.activeElement !== focusedBefore) deps.sound?.("move");
    }
    if (deps.top() !== top || top.root === null) return;
    if (deps.input.pressed("menuConfirm")) {
      const item = focusedItem(document, top.root);
      if (item !== null && isChoiceStepper(item)) {
        stepValueControl(item, 1);
        deps.sound?.("confirm");
      } else if (item !== null) {
        this.lastActivation = this.#source();
        item.click?.();
      }
      return;
    }
    if (deps.input.pressed("menuBack")) {
      this.#repeat.reset();
      deps.sound?.("back");
      deps.back(top);
    }
  }

  /** The source of a menu Action this Frame: the Active Device of `input` (default: the Menu Input). */
  #source(input: Input = this.#deps.input): ActivationSource {
    return input.device === "gamepad" ? "gamepad" : "keyboard";
  }
}
