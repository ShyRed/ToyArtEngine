/**
 * Defining a Screen (UI-11, M05 contract §11.1): a named menu or panel that the Screen Stack
 * mounts into an Overlay Slot, with its Binding Context, an optional Tick Hold and a modal flag.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { LocalPlayerSlot } from "@toyart/input";
import type { UiElement } from "../dom/ui_dom.ts";
import type { OverlaySlotName } from "../overlay/slot_names.ts";
import { uiErrors } from "../ui_errors.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import type { FocusGroup, FocusGroupOptions } from "./focus_group.ts";

/** A Screen as a Game defines it. */
export interface ScreenDefinition<P = void> {
  /** camelCase, optionally with one dotted prefix ("pause", "demo.title"); TAE9402 otherwise. */
  readonly name: string;
  readonly doc: string;
  /** Binding Context pushed while this Screen is on the stack. Default "menu"; null pushes none (HUD-like Screens). */
  readonly context?: string | null;
  /** Hold Ticks (time.hold("ui.screen:<name>")) while on the stack. Default false (multiplayer cannot hold). */
  readonly holdTicks?: boolean;
  /** Modal: backdrop, aria-modal, Tab contained, everything below inert. Default true. */
  readonly modal?: boolean;
  /**
   * Whether menuBack closes the Screen when its view has no onBack (or onBack returns false).
   * Default true. Root Screens such as a title Screen set false: Escape or gamepad Start then does
   * nothing there.
   */
  readonly dismissible?: boolean;
  /** Slot the root mounts into. Default "modal". */
  readonly slot?: OverlaySlotName;
  /** String key for the accessible name when the Screen has no element with data-toy-screen-title. */
  readonly labelKey?: string;
  /**
   * CSS selector of the control focused on push and when the Screen becomes top again (M22
   * §13.4); default: the first `[data-toy-default-focus]`, else the first focusable control, else
   * the root itself (`tabindex="-1"`).
   */
  readonly defaultFocus?: string;
  /** Builds the Screen's content into host.element; returns hooks (or nothing). */
  mount(host: ScreenHost<P>): ScreenView | void;
}

/** What a Screen's mount receives. */
export interface ScreenHost<P> {
  /** The Screen root (<section class="toy-screen toy-panel" role="dialog" aria-modal="true"> when modal). */
  readonly element: UiElement;
  /** The props given to push() or replace(). */
  readonly props: P;
  /** The Screen's Menu Owner: the Local Player whose Input navigates it (M20 §5; 0 alone). */
  readonly player: LocalPlayerSlot;
  /**
   * The ui runtime. Bound Values (and widgets built on them, such as Choice Steppers) created
   * through it are disposed with the Screen automatically; other resources (a Preact tree, a
   * focus group made for content that comes and goes) need the view's `dispose`.
   */
  readonly ui: UiRuntime;
  /** The Game's World (Resources, queries). */
  readonly world: World;
  /** Closes this Screen (wherever it is on the stack) with an optional result. */
  close(result?: unknown): void;
  /** Declares a focus group inside the Screen (§11.4); groups are navigated in declaration order. */
  focusGroup(container: UiElement, options?: FocusGroupOptions): FocusGroup;
}

/** Hooks a Screen's mount may return. */
export interface ScreenView {
  /** Back (menuBack, Escape, gamepad East/Start): return true when handled; otherwise the Screen pops when dismissible. */
  onBack?(): boolean;
  /** Called after the Screen became the top again (a Screen above it closed). */
  onResume?(): void;
  /** Called when the Screen's root is removed (after its leave transition). */
  dispose?(): void;
}

/**
 * Screen names: camelCase with at most one dotted prefix. The engine's own Screens may also use
 * `engine.<area>.<name>` (the M09 connection Screens `engine.net.<kind>`, M09 §11.4).
 */
export const SCREEN_NAME: RegExp =
  /^(?:[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)?|engine\.[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9]*)$/;

/** Validates the name (TAE9402) and returns the definition frozen. */
export function defineScreen<P = void>(definition: ScreenDefinition<P>): ScreenDefinition<P> {
  if (typeof definition.name !== "string" || !SCREEN_NAME.test(definition.name)) {
    throw uiErrors.invalidScreenName({ name: String(definition.name) });
  }
  return Object.freeze({ ...definition });
}
