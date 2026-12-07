/**
 * What every tab of the settings Screen shares (M16 contract §17.1): the members a tab builder
 * reads, the content it returns, and the percent controls most tabs use. Every control writes
 * `game.settings.update(patch)` on change; the store validates, applies to the Game within the
 * Frame, saves to device storage at the end of the Frame and mirrors to the Account (M05, M06).
 *
 * Internal module.
 *
 * @module
 */

import type { Input } from "@toyart/input";
import type { Renderer } from "@toyart/render";
import { type HudWidget, sliderControl, type UiElement, type UiRuntime } from "@toyart/ui";
import type { SettingsStore } from "../../settings/settings_store.ts";

/** What a tab builder reads. */
export interface SettingsTabHost {
  readonly ui: UiRuntime;
  readonly settings: SettingsStore;
  /**
   * The Menu Owner's Input (Bindings, rebinding capture, Binding Presets): slot 0's unless another
   * Local Player opened the Screen, so the capture listens to that Player's devices.
   */
  readonly input: Input;
  /**
   * True when `input` is slot 0's, whose Bindings the store writes back to the settings. Another
   * Local Player's Binding changes last for the session (M20 §16 defers per-seat persistence).
   */
  readonly bindingsPersist: boolean;
  /** Browser Games: the Quality shown while the Player has not chosen one. */
  readonly renderer?: Pick<Renderer, "quality" | "autoQuality">;
}

/** The built content of one tab: its elements (in order) and their teardown. */
export interface SettingsTabContent {
  readonly elements: readonly UiElement[];
  dispose(): void;
}

/** Builds the content of one tab. */
export type SettingsTabBuilder = (host: SettingsTabHost) => SettingsTabContent;

/** Content made of widgets: their elements, disposed together. */
export function widgetContent(widgets: readonly HudWidget[]): SettingsTabContent {
  return {
    elements: widgets.map((widget) => widget.element),
    dispose: () => widgets.forEach((widget) => widget.dispose()),
  };
}

/** Joins several contents into one. */
export function joinContent(parts: readonly SettingsTabContent[]): SettingsTabContent {
  return {
    elements: parts.flatMap((part) => part.elements),
    dispose: () => parts.forEach((part) => part.dispose()),
  };
}

/** `value` (0..1) as a whole percentage. */
export function toPercent(value: number): number {
  return Math.round(value * 100);
}

/**
 * A 0–100 % slider (step 5, TUNED) over a 0..1 setting; `min` raises the lowest percentage (the
 * resolution scale starts at 50 %). The readout is the localized percentage.
 */
export function percentSlider(
  ui: UiRuntime,
  options: {
    readonly labelKey: string;
    readonly value: () => number;
    readonly onChange: (value: number) => void;
    readonly min?: number;
  },
): HudWidget {
  return sliderControl(ui, {
    labelKey: options.labelKey,
    min: options.min ?? 0,
    max: 100,
    step: PERCENT_STEP,
    value: () => toPercent(options.value()),
    format: (percent) => ui.localization.t("engine.settings.percent", { value: percent / 100 }),
    onChange: (percent) => options.onChange(percent / 100),
  });
}

/** Percent sliders move in steps of this many percent (TUNED). */
export const PERCENT_STEP = 5;
