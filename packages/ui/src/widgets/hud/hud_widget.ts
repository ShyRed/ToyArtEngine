/**
 * What every HUD widget shares (UI-05, M05 contract §12.3; UI-23, M22 §14): the returned element
 * and dispose, the plate (`hudPlate`), the `icon` option (`prependHudIcon`), the
 * `label` option, element creation through `ui.document` (TAE9403 headless without one), default
 * Bound labels, and the cached message selector that formats a String Table message only when its
 * key, an argument or the locale changed (a steady value allocates nothing).
 *
 * @module
 */

import type { Selector } from "../../bindings/bound.ts";
import type { UiElement, UiNode } from "../../dom/ui_dom.ts";
import type { IconName } from "../../icons/icon_names.g.ts";
import type { MessageArgSelectors } from "../../localization/localization.ts";
import { screensInternal } from "../../screens/screens_internal.ts";
import { uiErrors } from "../../ui_errors.ts";
import type { UiRuntime } from "../../ui_runtime.ts";
import { widgetIcon } from "../widget_icon.ts";
import { ensureHudCss } from "./hud_sheet.ts";

/** A widget: its root element (mount it yourself) and its teardown. */
export interface HudWidget {
  readonly element: UiElement;
  dispose(): void;
}

/** Options every HUD widget accepts. */
export interface HudWidgetOptions {
  /** Label of the widget's main Bound (logs, TAE9401, automation `boundWrites(label)`). Default "hud.<kind>#<n>". */
  readonly label?: string;
  /**
   * Icon shown first on the plate (M22 §14): an icon of the sprite (`<toy-icon>`), or a node of
   * your own (a `<toy-glyph>` or an SVG, the M05 form).
   */
  readonly icon?: IconName | UiNode;
}

/**
 * Prepends the `icon` option to `element`: a name becomes a decorative `<toy-icon
 * class="toy-hud__icon">`, a node is used as is. Returns the icon element (the target of the
 * pickup bump), or null without an icon.
 */
export function prependHudIcon(
  ui: UiRuntime,
  site: string,
  element: UiElement,
  icon: IconName | UiNode | undefined,
): UiElement | null {
  if (icon === undefined) return null;
  if (typeof icon === "string") {
    const document = ui.document;
    if (document === null) throw uiErrors.uiNeedsDocument({ site });
    const node = widgetIcon(document, icon, "toy-hud__icon");
    element.prepend(node);
    return node;
  }
  element.prepend(icon);
  return typeof (icon as Partial<UiElement>).setAttribute === "function" ? icon as UiElement : null;
}

/** A new element `<tag class="className">` in `ui.document`; TAE9403 when there is none. */
export function widgetElement(
  ui: UiRuntime,
  site: string,
  tag: string,
  className: string,
): UiElement {
  const document = ui.document;
  if (document === null) throw uiErrors.uiNeedsDocument({ site });
  const element = document.createElement(tag);
  element.setAttribute("class", className);
  return element;
}

/**
 * The root of a HUD widget: `<tag class="className toy-hud__plate">` (the plate of M22 §14), with
 * the HUD style sheet mounted once.
 */
export function hudPlate(
  ui: UiRuntime,
  site: string,
  tag: string,
  className: string,
): UiElement {
  const element = widgetElement(ui, site, tag, `${className} toy-hud__plate`);
  ensureHudCss(ui);
  return element;
}

/**
 * The main Bound's label: the `label` option, else `hud.<kind>#<n>` with `n` counted per runtime
 * (never module-global, I8).
 */
export function widgetLabel(ui: UiRuntime, kind: string, label: string | undefined): string {
  if (label !== undefined) return label;
  const id = screensInternal(ui.screens).nextId("hud");
  return `hud.${kind}#${id.slice("hud-".length)}`;
}

/** Value of one message argument. */
type ArgValue = string | number | Date;

/**
 * A selector of the formatted message: re-formats (`ui.localization.t`) only when the key, an
 * argument value (Object.is) or `localization.version` changed, else returns the same string.
 * A null key yields "" (callers hide the element).
 */
export function messageSelector(
  ui: UiRuntime,
  key: Selector<string | null>,
  args: MessageArgSelectors | undefined,
): Selector<string> {
  const names = Object.keys(args ?? {});
  const selectors = names.map((name) => args![name]);
  const values: ArgValue[] = new Array(names.length);
  let lastKey: string | null = null;
  let lastVersion = -1;
  let text = "";
  return (world) => {
    const currentKey = key(world);
    let changed = currentKey !== lastKey || ui.localization.version !== lastVersion;
    for (let i = 0; i < selectors.length; i++) {
      const value = selectors[i](world);
      if (!Object.is(value, values[i])) {
        values[i] = value;
        changed = true;
      }
    }
    if (!changed) return text;
    lastKey = currentKey;
    lastVersion = ui.localization.version;
    if (currentKey === null) {
      text = "";
      return text;
    }
    const record: Record<string, ArgValue> = {};
    for (let i = 0; i < names.length; i++) record[names[i]] = values[i];
    text = ui.localization.t(currentKey, record);
    return text;
  };
}
