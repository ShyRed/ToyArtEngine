/**
 * The view logic of `<toy-glyph>` (M05 contract §9.4), independent of custom elements so Deno
 * tests run it on a fake element: one Bound whose revision changes with the control
 * (`glyphControl` identity on the Active Device), `input.deviceVersion`, `ui.glyphs.version`,
 * `localization.version` and the attributes; the element re-renders in the write pass of that
 * flush, so a device switch shows in the same Frame (exit criterion 4).
 *
 * Rules: `label="full"` (default) names "Action: control", `"control"` the control only, `"none"`
 * makes the Glyph decorative (`aria-hidden`, no role, no label). An unbound target shows a "?"
 * keycap and logs TAE9506 once per target and device, except on touch, where it hides silently.
 * Outside an Overlay the element shows its `control` attribute's default Glyph (or nothing) and
 * logs TAE9507 once per element.
 *
 * Local co-op (M20 §5): without a Player the Glyph follows the Menu Input (the Menu Owner's
 * Active Device and Bindings: slot 0 unless a Screen another Player owns is open); with
 * `{ player }` or the `player` attribute (a slot, 0–3) it follows that Player's Input (slot 0's
 * while that Player has not joined).
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import {
  type Binding,
  type BindingDeviceKind,
  type BindingTarget,
  formatBinding,
  type Input,
  type LocalPlayerSlot,
  parseBindingString,
} from "@toyart/input";
import type { UiDocument, UiElement } from "../dom/ui_dom.ts";
import { ENGINE_STRING_TABLES } from "../localization/engine_strings.ts";
import { uiErrors } from "../ui_errors.ts";
import type { MenuInput } from "../screens/menu_input.ts";
import { resolveUiInput } from "../ui_input.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import { defaultGlyph, englishKeyLabel } from "./default_glyphs.ts";
import { isKeyControl } from "./control_shapes.ts";
import { glyphNodeOf, instantiateGlyph } from "./glyph_templates.ts";
import type { UiGlyphsInternal } from "./ui_glyphs.ts";

/** The element's attributes (null when absent). */
export interface GlyphAttributes {
  readonly action: string | null;
  readonly control: string | null;
  readonly device: string | null;
  readonly label: string | null;
  /** The `player` attribute: the Local Player slot ("0"–"3") whose device the Glyph follows. */
  readonly player?: string | null;
}

/** Options of {@link bindGlyph}. */
export interface BindGlyphOptions {
  /** Follow this Local Player's Input (HUD Glyphs); the `player` attribute wins when set. */
  readonly player?: LocalPlayerSlot;
}

/** A bound Glyph view. */
export interface GlyphBinding {
  update(attributes: GlyphAttributes): void;
  dispose(): void;
}

/** Marks an element that already logged TAE9507 (a property on the element, not module state). */
const WARNED_OUTSIDE = Symbol("toyart.glyphOutsideOverlay");
const UNBOUND = { kind: "key", label: "?" } as const;

/** The forced device of the attribute, or null to follow the Active Device. */
function forcedDevice(value: string | null): BindingDeviceKind | null {
  return value === "keyboardMouse" || value === "gamepad" || value === "touch" ? value : null;
}

/** The slot of the `player` attribute, or null when absent or not 0–3. */
function playerSlot(value: string | null | undefined): LocalPlayerSlot | null {
  return value === "0" || value === "1" || value === "2" || value === "3"
    ? Number(value) as LocalPlayerSlot
    : null;
}

/** The `control` attribute as a Binding, or null (absent or not a Binding string). */
function parseControl(value: string | null): Binding | null {
  if (value === null) return null;
  try {
    return parseBindingString(value);
  } catch {
    return null;
  }
}

/** Sets or removes an attribute only when it changes. */
function put(element: UiElement, name: string, value: string | null): void {
  if (element.getAttribute(name) === value) return;
  if (value === null) element.removeAttribute(name);
  else element.setAttribute(name, value);
}

/** Writes the accessible name for the label mode. */
function writeName(element: UiElement, mode: string | null, name: string): void {
  if (mode === "none") {
    put(element, "aria-hidden", "true");
    put(element, "role", null);
    put(element, "aria-label", null);
    return;
  }
  put(element, "aria-hidden", null);
  put(element, "role", "img");
  put(element, "aria-label", name);
}

/** The element's own document (real elements and the fakes have one). */
function documentOf(element: UiElement): UiDocument | null {
  return (element as { readonly ownerDocument?: UiDocument | null }).ownerDocument ?? null;
}

/**
 * Binds `element` to the Glyph of `attributes` in `ui` (null: outside an Overlay);
 * `options.player` makes it follow that Local Player's device.
 */
export function bindGlyph(
  ui: UiRuntime | null,
  element: UiElement,
  attributes: GlyphAttributes,
  options?: BindGlyphOptions,
): GlyphBinding {
  if (ui === null) return bindOutsideOverlay(element, attributes);
  let current = attributes;
  let attributeRevision = 1;
  let parsedControl = parseControl(current.control);
  let device: BindingDeviceKind = "keyboardMouse";
  let control: Binding | null = null;
  let seenAttributes = 0;
  let seenDeviceVersion = -1;
  let seenGlyphs = -1;
  let seenLocalization = -1;
  let revision = 0;

  const deviceOf = (input: Input): BindingDeviceKind =>
    forcedDevice(current.device) ?? (input.device === "none" ? input.defaultDevice : input.device);
  const controlOf = (input: Input, on: BindingDeviceKind): Binding | null => {
    if (current.control !== null) return parsedControl;
    if (current.action === null) return null;
    return input.bindings.glyphControl(current.action as BindingTarget, on);
  };

  // The runtime's Menu Input (one per runtime); a stand-in `ui` without one gets its own.
  let menu: MenuInput | null = (ui.glyphs as Partial<UiGlyphsInternal>).menuInput ?? null;
  const bound = ui.bind((world) => {
    menu ??= resolveUiInput(world);
    const player = playerSlot(current.player) ?? options?.player ?? null;
    const input = player === null ? menu : menu.inputOf(player);
    const nextDevice = deviceOf(input);
    const nextControl = controlOf(input, nextDevice);
    if (
      nextDevice !== device || nextControl !== control || revision === 0 ||
      input.deviceVersion !== seenDeviceVersion || ui.glyphs.version !== seenGlyphs ||
      ui.localization.version !== seenLocalization || attributeRevision !== seenAttributes
    ) {
      device = nextDevice;
      control = nextControl;
      seenDeviceVersion = input.deviceVersion;
      seenGlyphs = ui.glyphs.version;
      seenLocalization = ui.localization.version;
      seenAttributes = attributeRevision;
      revision += 1;
    }
    return revision;
  }, { label: "toy-glyph" });

  const actionName = (action: string): string => {
    const l10n = ui.localization;
    if (l10n.has(`action.${action}`)) return l10n.t(`action.${action}`);
    if (l10n.has(`engine.action.${action}`)) return l10n.t(`engine.action.${action}`);
    return action;
  };

  /** "Jump: Space" for label="full" with an action, else the control label alone. */
  const accessibleName = (controlLabel: string): string =>
    current.label !== "control" && current.action !== null
      ? ui.localization.t("engine.glyph.full", {
        action: actionName(current.action),
        control: controlLabel,
      })
      : controlLabel;

  const render = () => {
    const document = ui.document ?? documentOf(element);
    put(element, "data-device", device);
    if (control === null) {
      put(element, "data-control", null);
      const target = current.action ?? current.control;
      const hide = target === null || document === null ||
        (device === "touch" && current.control === null);
      if (hide) {
        put(element, "hidden", "");
        if (element.firstChild !== null) element.replaceChildren();
        return;
      }
      (ui.glyphs as Partial<UiGlyphsInternal>).warnUnbound?.(target, device);
      put(element, "hidden", null);
      const unbound = glyphNodeOf(UNBOUND, ui.glyphs.gamepadStyle);
      element.replaceChildren(instantiateGlyph(unbound, document));
      writeName(element, current.label, accessibleName(ui.localization.t("engine.glyph.unbound")));
      return;
    }
    put(element, "data-control", formatBinding(control));
    put(element, "hidden", null);
    if (document !== null) element.replaceChildren(ui.glyphs.render(control, document));
    writeName(element, current.label, accessibleName(ui.glyphs.label(control)));
  };
  bound.watch(render, { immediate: true });

  return {
    update(next) {
      current = next;
      parsedControl = parseControl(next.control);
      attributeRevision += 1;
    },
    dispose: () => bound.dispose(),
  };
}

/** The English name of a control (outside an Overlay no String Table chain exists). */
function englishName(control: Binding): string {
  const id = formatBinding(control);
  if (isKeyControl(id)) return englishKeyLabel(id);
  return ENGINE_STRING_TABLES[0].strings[`engine.control.${id}`] ?? id;
}

/** Outside an Overlay: the `control` attribute's default Glyph, TAE9507 once per element. */
function bindOutsideOverlay(element: UiElement, attributes: GlyphAttributes): GlyphBinding {
  const marked = element as unknown as { [WARNED_OUTSIDE]?: true };
  if (marked[WARNED_OUTSIDE] !== true) {
    marked[WARNED_OUTSIDE] = true;
    getLogger("ui").warn(uiErrors.glyphOutsideOverlay({ element: describe(attributes) }));
  }
  const render = (current: GlyphAttributes) => {
    const control = parseControl(current.control);
    const document = documentOf(element);
    if (control === null || document === null) {
      put(element, "hidden", "");
      if (element.firstChild !== null) element.replaceChildren();
      return;
    }
    put(element, "hidden", null);
    put(element, "data-control", formatBinding(control));
    element.replaceChildren(
      instantiateGlyph(glyphNodeOf(defaultGlyph(control, "position"), "position"), document),
    );
    writeName(element, current.label, englishName(control));
  };
  render(attributes);
  return { update: render, dispose() {} };
}

function describe(attributes: GlyphAttributes): string {
  if (attributes.action !== null) return `action="${attributes.action}"`;
  if (attributes.control !== null) return `control="${attributes.control}"`;
  return "no action";
}
