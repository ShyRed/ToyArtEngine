/**
 * The default control of a Screen (UI-22, M22 contract §13.4): what a Screen focuses on push, and
 * on pop when the control it had focused before is gone. In order:
 *
 * 1. the first match of the definition's `defaultFocus` selector that can take focus;
 * 2. the first `[data-toy-default-focus]` element that can take focus;
 * 3. the selected item of the first focus group with items (the first item before any move);
 * 4. the first tabbable element;
 * 5. none: the Screen focuses its root, made focusable with `tabindex="-1"`.
 *
 * Pure functions over the structural DOM types.
 *
 * @module
 */

import type { UiElement } from "../dom/ui_dom.ts";
import type { ScreenFocusGroup } from "./focus_group.ts";
import { isInert, tabbables } from "./screen_focus.ts";

/** The attribute that marks a Screen's default control when it has no `defaultFocus`. */
export const DEFAULT_FOCUS_ATTRIBUTE = "data-toy-default-focus";

/** True when `element` can take focus: not disabled, not hidden, not inert. */
export function canTakeFocus(element: UiElement): boolean {
  if (element.hasAttribute("disabled")) return false;
  if (element.closest("[hidden]") !== null) return false;
  return !isInert(element) && typeof element.focus === "function";
}

/** The first match of `selector` under `root` that can take focus, or null. */
function firstFocusable(root: UiElement, selector: string): UiElement | null {
  const matches = root.querySelectorAll(selector);
  for (let i = 0; i < matches.length; i++) {
    if (canTakeFocus(matches[i])) return matches[i];
  }
  return null;
}

/**
 * The default control of a Screen root (see the module doc for the order), or null when the
 * Screen has no focusable control (the caller focuses the root). `groups` are the Screen's focus
 * groups in declaration order. An invalid `defaultFocus` selector is skipped.
 */
export function defaultFocusTarget(
  root: UiElement,
  defaultFocus: string | undefined,
  groups: readonly ScreenFocusGroup[],
): UiElement | null {
  if (defaultFocus !== undefined && defaultFocus !== "") {
    try {
      const match = firstFocusable(root, defaultFocus);
      if (match !== null) return match;
    } catch {
      // A selector the document cannot parse falls through to the attribute rule.
    }
  }
  const marked = firstFocusable(root, `[${DEFAULT_FOCUS_ATTRIBUTE}]`);
  if (marked !== null) return marked;
  for (const group of groups) {
    const items = group.items;
    if (items.length > 0) return items[Math.min(group.index, items.length - 1)];
  }
  return tabbables(root)[0] ?? null;
}

/** The group that holds `element` and the item index there, or null. */
export function groupOf(
  groups: readonly ScreenFocusGroup[],
  element: UiElement,
): { readonly group: ScreenFocusGroup; readonly index: number } | null {
  for (const group of groups) {
    const index = group.indexOf(element);
    if (index >= 0) return { group, index };
  }
  return null;
}

/** Makes the root focusable for a Screen without a focusable control (`tabindex="-1"`). */
export function focusableRoot(root: UiElement): UiElement {
  if (root.getAttribute("tabindex") === null) root.setAttribute("tabindex", "-1");
  return root;
}
