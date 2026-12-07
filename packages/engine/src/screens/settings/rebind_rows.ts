/**
 * The rebinding rows of the Controls tab (M16 contract §17.1, INP-07): one row per rebindable
 * Action (gameplay Actions whose default Bindings are all buttons), showing its current control per
 * device kind (keyboard and mouse, gamepad) and a Rebind button. Rebind captures the next control
 * (`input.captureNext`, Escape or gamepad Start cancels; a mouse button is captured by clicking the
 * row's keyboard-and-mouse cell, marked `data-toy-capturing` while it waits, and a click anywhere
 * else cancels) and applies it with
 * `input.bindings.rebind` (which replaces the Action's control of that device kind); a conflict
 * changes nothing and is shown in the status line. Binding changes reach the settings through the
 * store's write-back (M05 §13.2), so the device storage and the Account copy follow.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError } from "@toyart/core";
import {
  type Binding,
  type BindingConflict,
  bindingDimension,
  type BindingTarget,
  type EventTargetLike,
  type Input,
} from "@toyart/input";
import type { UiElement, UiRuntime } from "@toyart/ui";
import { screenButton, screenElement } from "../screen_context.ts";
import type { SettingsTabContent } from "./settings_tab.ts";

/** The device kinds a row shows (touch rebinding is M18). */
export const REBIND_DEVICES = ["keyboardMouse", "gamepad"] as const;

/** The Actions with a row: gameplay Actions whose defaults are buttons only. */
export function rebindableActions(input: Input): BindingTarget[] {
  const bindings = input.bindings;
  return bindings.targets.filter((target) => {
    if (bindings.contextOf(target) !== "gameplay") return false;
    const defaults = bindings.defaults(target);
    return defaults.length > 0 &&
      defaults.every((binding) => bindingDimension(binding) === "button");
  });
}

/** The visible name of a target: `engine.action.<target>`, else the target itself. */
function actionName(ui: UiRuntime, target: string): string {
  const key = `engine.action.${target}`;
  return ui.localization.has(key) ? ui.localization.t(key) : target;
}

/** The text of a control (its Glyph label), or "not bound". */
function controlText(ui: UiRuntime, control: Binding | null): string {
  return control === null ? ui.localization.t("engine.glyph.unbound") : ui.glyphs.label(control);
}

/** "<control> is already used by <action>." for the first conflict. */
export function conflictText(ui: UiRuntime, conflict: BindingConflict): string {
  return ui.localization.t("engine.rebind.conflict", {
    control: ui.glyphs.label(conflict.control),
    action: actionName(ui, conflict.target ?? conflict.reservedBy ?? conflict.context),
  });
}

/** One row's elements. */
interface RebindRow {
  readonly target: BindingTarget;
  readonly name: UiElement;
  readonly controls: readonly UiElement[];
}

/** Builds the rows and the status line. */
export function rebindRows(ui: UiRuntime, input: Input): SettingsTabContent {
  const status = screenElement(ui, "p", "toy-text toy-rebind__status");
  status.setAttribute("role", "status");
  let capturing = false;
  // Closing the Screen (or switching tabs) cancels a pending capture.
  const stop = new AbortController();
  const rebind = async (target: BindingTarget, mouseCell: UiElement) => {
    if (capturing) return;
    capturing = true;
    status.textContent = ui.localization.t("engine.rebind.waiting");
    mouseCell.setAttribute("data-toy-capturing", "");
    try {
      const binding = await input.captureNext({
        devices: REBIND_DEVICES,
        signal: stop.signal,
        // A mouse button binds only by a pointer down here (the Rebind button's own click
        // started the capture and must not end it).
        pointerTarget: mouseCell as unknown as EventTargetLike,
      });
      status.replaceChildren();
      if (binding === null || stop.signal.aborted) return;
      const result = input.bindings.rebind(target, binding);
      if (!result.applied) status.textContent = conflictText(ui, result.conflicts[0]);
    } catch (error) {
      status.replaceChildren();
      // A control the Action cannot take (TAE3016) changes nothing; anything else is logged.
      if (!isToyArtError(error, "TAE3016")) getLogger("engine").warn(String(error));
    } finally {
      mouseCell.removeAttribute("data-toy-capturing");
      capturing = false;
    }
  };

  const rows: RebindRow[] = [];
  const elements = rebindableActions(input).map((target) => {
    const row = screenElement(ui, "div", "toy-rebind");
    row.setAttribute("data-toy-target", target);
    const name = screenElement(ui, "span", "toy-text toy-rebind__action");
    name.id = `toy-rebind-${target}`;
    const controls = REBIND_DEVICES.map((device) => {
      const cell = screenElement(ui, "span", "toy-text toy-rebind__control");
      cell.setAttribute("data-toy-device", device);
      return cell;
    });
    const button = screenButton(
      ui,
      "engine.settings.rebind",
      () => void rebind(target, controls[0]),
    );
    button.setAttribute("aria-describedby", name.id);
    row.append(name, ...controls, button);
    rows.push({ target, name, controls });
    return row;
  });

  let renderedLocale = -1;
  const render = () => {
    renderedLocale = ui.localization.version;
    for (const row of rows) {
      row.name.textContent = actionName(ui, row.target);
      REBIND_DEVICES.forEach((device, index) => {
        row.controls[index].textContent = controlText(
          ui,
          input.bindings.glyphControl(row.target, device),
        );
      });
    }
  };
  // Any Binding change (rebind, reset, preset, another tab) or locale switch re-renders the rows.
  const bound = ui.bind(() => input.bindings.version, {
    equals: (previous, next) => previous === next && renderedLocale === ui.localization.version,
  });
  render();
  bound.watch(render);
  return {
    elements: [...elements, status],
    dispose() {
      bound.dispose();
      stop.abort();
    },
  };
}
