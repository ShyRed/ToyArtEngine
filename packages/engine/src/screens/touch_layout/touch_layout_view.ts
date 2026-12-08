/**
 * The content of the touch layout Screen (INP-15; M18 contract §12.4), loaded on demand by
 * `touch_layout_screen.ts`. The current Perspective's Touch Layout shows in editing mode: dragging
 * a control moves it and selects it; the panel picks the selected control (stepper), moves it with
 * X and Y sliders (keyboard and gamepad: 0.01 per step), sets its size (75–150 %) and opacity
 * (20–100 %), mirrors the layout, resets this Perspective (Reset) and closes (Done). Every change
 * writes `game.settings.update` once (a drag writes at its end), and the touch glue re-lays the
 * controls from the setting.
 *
 * Without touch controls (a headless Game) the panel says so and offers Done.
 *
 * @module
 */

import type { HudWidget, ScreenHost, UiElement } from "@toyart/ui";
import { choiceStepper, sliderControl, toggleControl } from "@toyart/ui";
import type { TouchLayoutSettings } from "@toyart/input";
import type { SettingsStore } from "../../settings/settings_store.ts";
import { touchGlueOf } from "../../touch/touch_lazy.ts";
import { screenButton, screenElement } from "../screen_context.ts";
import {
  overrideOf,
  resetPerspective,
  withControlChange,
  withMirrored,
} from "./touch_layout_edits.ts";

/** Builds the panel into `container`; returns its dispose. */
export async function mountTouchLayoutView(
  host: ScreenHost<void>,
  container: UiElement,
  settings: SettingsStore,
): Promise<() => void> {
  const ui = host.ui;
  const touchLayout = (): TouchLayoutSettings => settings.value.input.touchLayout;
  const write = (next: TouchLayoutSettings) => settings.update({ input: { touchLayout: next } });
  let selected: string | null = null;
  const session = await touchGlueOf(host.world)?.edit({
    onSelect(id) {
      selected = id;
    },
    onEdit(id, x, y) {
      const control = session?.runtime.layout.controls.find((entry) => entry.id === id);
      if (control !== undefined) write(withControlChange(touchLayout(), control, { x, y }));
    },
  }) ?? null;
  if (session === null) {
    const note = screenElement(ui, "p", "toy-text");
    note.setAttribute("data-toy-text", "engine.menu.touchLayout.unavailable");
    container.append(note, screenButton(ui, "engine.menu.touchLayout.done", () => host.close()));
    host.focusGroup(container);
    return () => {};
  }
  const runtime = session.runtime;
  /** The selected control (the first one until the Player picks another). */
  const current = () =>
    runtime.layout.controls.find((control) => control.id === selected) ??
      runtime.layout.controls[0];
  const change = (patch: Parameters<typeof withControlChange>[2]) => {
    const control = current();
    if (control !== undefined) write(withControlChange(touchLayout(), control, patch));
  };
  const read = <K extends "x" | "y" | "scale" | "opacity">(key: K) => () => {
    const control = current();
    return control === undefined ? 0 : overrideOf(touchLayout(), control)[key];
  };
  const percent = (value: number) => `${Math.round(value * 100)} %`;
  const slider = (
    key: "x" | "y" | "scale" | "opacity",
    labelKey: string,
    min: number,
    max: number,
    step: number,
  ) =>
    sliderControl(ui, {
      labelKey,
      min,
      max,
      step,
      value: read(key),
      format: percent,
      onChange: (value) => change({ [key]: value }),
    });

  const widgets: HudWidget[] = [
    choiceStepper(ui, {
      labelKey: "engine.menu.touchLayout.control",
      choices: runtime.layout.controls.map((control) => ({
        value: control.id,
        key: control.labelKey ?? `engine.menu.touchLayout.control.${control.id}`,
      })),
      value: () => current()?.id ?? "",
      onChange: (id) => {
        selected = id;
      },
    }),
    slider("x", "engine.menu.touchLayout.x", 0, 1, 0.01),
    slider("y", "engine.menu.touchLayout.y", 0, 1, 0.01),
    slider("scale", "engine.menu.touchLayout.size", 0.75, 1.5, 0.05),
    slider("opacity", "engine.menu.touchLayout.opacity", 0.2, 1, 0.05),
    toggleControl(ui, {
      labelKey: "engine.menu.touchLayout.mirror",
      value: () => touchLayout().mirrored,
      onChange: (mirrored) => write(withMirrored(touchLayout(), mirrored)),
    }),
  ];
  const panel = screenElement(ui, "div", "toy-stack");
  for (const widget of widgets) panel.append(widget.element);
  const buttons = screenElement(ui, "div", "toy-row");
  buttons.append(
    screenButton(
      ui,
      "engine.menu.touchLayout.reset",
      () => write(resetPerspective(touchLayout(), runtime.layout.perspective)),
    ),
    screenButton(ui, "engine.menu.touchLayout.done", () => host.close()),
  );
  container.append(panel, buttons);
  host.focusGroup(container);
  return () => {
    for (const widget of widgets) widget.dispose();
    session.end();
  };
}
