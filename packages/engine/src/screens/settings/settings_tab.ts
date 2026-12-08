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
import type { PlatformService } from "../../platform/platform_service.ts";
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
  /** Since M18 (§14): the Room status (Game Speed is offline only). Absent: offline. */
  readonly room?: { readonly status: string };
  /** Since M18 (§14): fullscreen (the Graphics row shows only with `capabilities.fullscreen`). */
  readonly platform?: Pick<PlatformService, "capabilities" | "fullscreen">;
  /** Since M18 (§14): opens the touch layout Screen (§12.4); absent: no row. */
  readonly openTouchLayout?: () => void;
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
 * resolution scale starts at 50 %), `max` the highest (the touch control size reaches 150 %) and
 * `step` changes the step (the text size moves by 25 %). `disabled` with `disabledHintKey` turns
 * it off with a hint (Game Speed in a Room). The readout is the localized percentage.
 */
export function percentSlider(
  ui: UiRuntime,
  options: {
    readonly labelKey: string;
    readonly value: () => number;
    readonly onChange: (value: number) => void;
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
    readonly disabled?: () => boolean;
    readonly disabledHintKey?: string;
  },
): HudWidget {
  return sliderControl(ui, {
    disabled: options.disabled,
    disabledHintKey: options.disabledHintKey,
    labelKey: options.labelKey,
    min: options.min ?? 0,
    max: options.max ?? 100,
    step: options.step ?? PERCENT_STEP,
    value: () => toPercent(options.value()),
    format: (percent) => ui.localization.t("engine.settings.percent", { value: percent / 100 }),
    onChange: (percent) => options.onChange(percent / 100),
  });
}

/** Percent sliders move in steps of this many percent (TUNED). */
export const PERCENT_STEP = 5;

/**
 * True while Touch Controls are on screen: the Overlay's `touch` layer holds the controls the
 * touch runtime mounted (M18 §14: the touch rows show only then).
 */
export function touchControlsShown(ui: UiRuntime): boolean {
  return (ui.layer("touch")?.children.length ?? 0) > 0;
}
