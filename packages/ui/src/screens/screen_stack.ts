/**
 * The Screen Stack (UI-11, M05 contract §11.2, §11.3): `ui.screens` pushes Screens into Overlay
 * Slots, couples each to its Binding Context and optional Tick Hold, makes lower layers and Screens
 * `inert`, contains Tab, exits pointer lock, restores focus on pop, plays the enter and leave
 * transitions and opens Screens with `openOn` (Action, pointer-lock exit, fullscreen exit, opt-in
 * window blur, the touch pause button). Screen changes throw TAE9408 inside Tick phases. While
 * the Overlay is attached it also keeps `data-toy-input` on the Overlay root (M22 §13.4).
 *
 * The state machine lives in `screen_controller.ts`, navigation in `screen_navigator.ts`, focus
 * rules in `screen_focus.ts`, root building in `screen_root.ts`.
 *
 * @module
 */

import type { ActionName, LocalPlayerSlot } from "@toyart/input";
import type { UiFramePart } from "../bindings/flush.ts";
import type { UiElement } from "../dom/ui_dom.ts";
import { InputDeviceAttribute } from "../input_device_attribute.ts";
import type { UiPartDeps } from "../ui_runtime.ts";
import { emitUiSound } from "../ui_sounds.ts";
import type { ScreenDefinition } from "./define_screen.ts";
import { type OpenOnOptions, type OpenOnSource, OpenOnTriggers } from "./open_on.ts";
import { createPauseButton } from "./pause_button.ts";
import { CLOSE_QUIET, ScreenController } from "./screen_controller.ts";
import type { ScreenEntry } from "./screen_entry.ts";
import { gameContainer } from "./screen_focus.ts";
import { ScreenNavigator } from "./screen_navigator.ts";
import {
  SCREENS_INTERNAL,
  type ScreensInternal,
  type ScreenStackWithInternal,
} from "./screens_internal.ts";

export type { OpenOnOptions } from "./open_on.ts";

/** Options of `ui.screens.push` (M20 contract §5). */
export interface ScreenPushOptions {
  /**
   * The Menu Owner: the Local Player whose Input navigates the Screen. Its context goes on that
   * Player's Input and, when the context blocks, `blocked` on every other joined Player's.
   * Default: the Menu Owner of the current top Screen, else slot 0.
   */
  readonly player?: LocalPlayerSlot;
}

/** A pushed Screen. */
export interface ScreenHandle<R = unknown> {
  /** The Screen's name (its definition's `name`). */
  readonly name: string;
  /** The Screen's Menu Owner (M20 §5); slot 0 once the owner left with the Screen open. */
  readonly player: LocalPlayerSlot;
  /** Resolves with the close() result (undefined on pop/clear) once the root is removed (§3.4, §11.3). */
  readonly closed: Promise<R | undefined>;
  /** Closes this Screen wherever it is on the stack (idempotent); `closed` resolves with `result`. */
  close(result?: R): void;
}

/** `ui.screens`. */
export interface ScreenStack {
  /** Names bottom to top (queued Screens included before attach). */
  readonly names: readonly string[];
  /** Name of the top Screen, or null when the stack is empty. */
  readonly top: string | null;
  /** Increments on every push, pop, replace and clear. */
  readonly version: number;
  /** The Menu Owner: the top Screen's `player`, or slot 0 when the stack is empty (M20 §5). */
  readonly owner: LocalPlayerSlot;
  /**
   * Pushes `screen` with its props (mounts it now when the Overlay is attached, else queues it);
   * `options.player` names its Menu Owner.
   */
  push<P>(screen: ScreenDefinition<P>, props: P, options?: ScreenPushOptions): ScreenHandle;
  /** Pushes a Screen that takes no props. */
  push(screen: ScreenDefinition<void>): ScreenHandle;
  /** Pops the top Screen (no-op on an empty stack). */
  pop(): void;
  /**
   * Pops the top Screen and pushes `screen` without exposing the one below (no context flicker);
   * the new Screen keeps the replaced Screen's Menu Owner.
   */
  replace<P>(screen: ScreenDefinition<P>, props: P): ScreenHandle;
  /** replace() for a Screen that takes no props. */
  replace(screen: ScreenDefinition<void>): ScreenHandle;
  /** Pops everything. */
  clear(): void;
  /** True while a Screen named `name` is anywhere on the stack. */
  isOpen(name: string): boolean;
  /**
   * While the stack is empty (or its top is non-modal), a `pressed` edge of `action` (Frame view,
   * read in ui.navigation) pushes `screen`. Every joined Local Player's Input is checked in slot
   * order; the first Player with the edge opens the Screen and becomes its Menu Owner. Pointer-lock,
   * fullscreen and blur triggers and the touch pause button open it for slot 0. Returns a stop
   * function (also unmounts the touch button).
   */
  openOn(action: ActionName, screen: ScreenDefinition<void>, options?: OpenOnOptions): () => void;
}

/** The Screens part: `ui.screens`, `ui.lastActivation`, navigation and the engine seams. */
export interface UiScreensPart extends UiFramePart {
  readonly screens: ScreenStack;
  readonly lastActivation: "pointer" | "keyboard" | "gamepad" | null;
  /** System `ui.navigation` (phase input), with the Frame's `time`. */
  navigate(frame: { readonly realDelta: number }): void;
  /** Sets the menu hold-to-repeat delay and interval in seconds (settings v5, M22 §13.5). */
  setMenuRepeat(delayS: number, intervalS: number): void;
  /** Attaches the Screens pushed before the Overlay existed (in push order). */
  attachQueued(): void;
  /** Removes every Screen root (the Overlay goes away); the stack itself stays. */
  detach(): void;
  pointerLockLost(cause: "player" | "engine"): void;
  fullscreenLeft(): void;
  windowBlurred(): void;
}

/** Creates the Screens part of one runtime. */
export function createScreens(deps: UiPartDeps): UiScreensPart {
  const triggers = new OpenOnTriggers();
  let removeRootListeners: (() => void) | null = null;
  let inputDevice: InputDeviceAttribute | null = null;
  /** The Player whose press `pressedTrigger` found this Frame (the next openOn owner). */
  let triggerPlayer: LocalPlayerSlot = 0;
  /** The first openOn trigger any joined Player pressed this Frame, in slot order. */
  const pressedByAnyPlayer = () => {
    const players = deps.input.players;
    for (let i = 0; i < players.length; i++) {
      const trigger = triggers.pressed(players[i].input);
      if (trigger !== null) {
        triggerPlayer = players[i].slot;
        return trigger;
      }
    }
    return null;
  };
  const navigator: ScreenNavigator = new ScreenNavigator({
    input: deps.input,
    top: () => controller.top,
    document: () => deps.overlay.attached ? deps.document : null,
    blocked: () => controller.loadingElement !== null,
    back: (entry) => {
      const handled = entry.view?.onBack?.() === true;
      if (!handled && entry.dismissible && controller.entries.includes(entry)) {
        controller.close(entry, undefined);
      }
    },
    pressedTrigger: () => (controller.canOpen ? pressedByAnyPlayer() : null),
    triggerInput: () => deps.input.inputOf(triggerPlayer),
    open: (trigger) => void controller.push(trigger.screen, undefined, null, triggerPlayer),
    sound: (event) => emitUiSound(deps.ui, event),
  });
  const controller = new ScreenController(
    deps,
    () => navigator.lastActivation !== "pointer",
    () => navigator.reset(),
  );
  const removeOwnerSource = deps.input.setOwnerSource(() => controller.owner);

  const handleOf = (entry: ScreenEntry, closed: Promise<unknown>): ScreenHandle => ({
    name: entry.name,
    get player() {
      return entry.player;
    },
    closed: closed as Promise<unknown | undefined>,
    close: (result?: unknown) => controller.close(entry, result),
  });
  const openFrom = (source: OpenOnSource) => {
    const trigger = triggers.forSource(source);
    if (trigger !== null && controller.canOpen) controller.push(trigger.screen, undefined, null, 0);
  };
  const internal: ScreensInternal = {
    setLoadingBlock(element) {
      controller.loadingElement = element;
      if (element !== null) navigator.reset();
      controller.applyInert();
    },
    refocusTop() {
      const top = controller.top;
      if (top !== null) controller.focusTop(top, null, false);
    },
    nextId: (prefix) => controller.nextId(prefix),
  };

  const screens: ScreenStackWithInternal = {
    names: controller.names,
    get top(): string | null {
      return controller.top?.name ?? null;
    },
    get version(): number {
      return controller.version;
    },
    get owner(): LocalPlayerSlot {
      return controller.owner;
    },
    push(
      screen: ScreenDefinition<unknown>,
      props?: unknown,
      options?: ScreenPushOptions,
    ): ScreenHandle {
      controller.guard(`ui.screens.push("${String(screen.name)}")`);
      const player = options?.player ?? controller.owner;
      const { entry, closed } = controller.push(screen, props, null, player);
      return handleOf(entry, closed);
    },
    pop(): void {
      controller.guard("ui.screens.pop()");
      const top = controller.top;
      if (top !== null) controller.close(top, undefined);
    },
    replace(screen: ScreenDefinition<unknown>, props?: unknown): ScreenHandle {
      controller.guard("ui.screens.replace()");
      const top = controller.top;
      const { entry, closed } = controller.push(screen, props, top, top?.player ?? 0);
      if (top !== null) controller.close(top, undefined, CLOSE_QUIET);
      return handleOf(entry, closed);
    },
    clear(): void {
      controller.guard("ui.screens.clear()");
      const all = [...controller.entries];
      for (let i = all.length - 1; i >= 0; i--) {
        const last = i === 0;
        controller.close(all[i], undefined, { restoreFocus: last, resume: false });
      }
    },
    isOpen: (name: string): boolean => controller.names.includes(name),
    openOn(action: ActionName, screen: ScreenDefinition<void>, options?: OpenOnOptions) {
      const removeTrigger = triggers.add(action, screen, options);
      let unmount = () => {};
      if (options?.touchButton !== false && deps.document !== null) {
        const button = createPauseButton(deps.document, () => {
          if (!controller.canOpen) return;
          navigator.lastActivation = "pointer";
          controller.push(screen, undefined, null, 0);
        });
        unmount = deps.ui.mount("top-right", button);
      }
      return () => {
        removeTrigger();
        unmount();
      };
    },
    [SCREENS_INTERNAL]: internal,
  };

  return {
    screens,
    get lastActivation() {
      return navigator.lastActivation;
    },
    setMenuRepeat(delayS, intervalS) {
      navigator.setRepeatTiming(delayS, intervalS);
    },
    navigate(frame) {
      inputDevice?.noteActiveDevice(deps.input.device);
      controller.syncPlayerContexts();
      controller.invalidateGroups();
      navigator.frame(frame);
    },
    attachQueued() {
      const root = deps.overlay.root;
      if (root !== null && removeRootListeners === null) {
        const onPointerDown = () => {
          navigator.lastActivation = "pointer";
          controller.ring.clear();
        };
        const onFocusOut = (event: Event) => {
          controller.ring.clear(event.target as unknown as UiElement | null);
        };
        root.addEventListener("pointerdown", onPointerDown, true);
        root.addEventListener("focusout", onFocusOut);
        const document = deps.document;
        const device = document === null
          ? null
          : new InputDeviceAttribute(root, gameContainer(root, document));
        inputDevice = device;
        removeRootListeners = () => {
          root.removeEventListener("pointerdown", onPointerDown, true);
          root.removeEventListener("focusout", onFocusOut);
          device?.dispose();
          inputDevice = null;
        };
      }
      const queued = [...controller.entries];
      for (const entry of queued) controller.attach(entry, false);
      const top = controller.top;
      if (top !== null && queued.includes(top)) controller.focusTop(top, null, false);
    },
    detach() {
      removeRootListeners?.();
      removeRootListeners = null;
      controller.detach();
    },
    pointerLockLost(cause) {
      if (cause === "engine" || controller.entries.length > 0) return;
      if (!deps.input.contexts.isActive("gameplay")) return;
      openFrom("pointerLock");
    },
    fullscreenLeft() {
      if (controller.entries.length > 0 || !deps.input.contexts.isActive("gameplay")) return;
      openFrom("fullscreen");
    },
    windowBlurred() {
      if (controller.entries.length > 0) return;
      openFrom("windowBlur");
    },
    evaluate: (frame) => controller.evaluate(frame),
    read: () => controller.read(),
    write: () => controller.write(),
    dispose() {
      controller.dispose();
      triggers.clear();
      removeOwnerSource();
    },
  };
}
