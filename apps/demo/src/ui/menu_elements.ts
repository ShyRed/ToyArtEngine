/**
 * Small builders for the demo's menus and HUD: every element the Screens create goes through these,
 * so the markup follows the accessible-menu rules of the engine's base CSS in one place (real
 * headings, `ul role="list"` of `li`, `<button type="button">`, Glyphs that are either named or
 * decorative). Text is never literal: elements carry a String Table key in `data-toy-text`, which the
 * engine translates when the element is mounted and again after every language switch.
 *
 * Elements are created through `ui.document` (the page's document in the browser, a fake one in
 * headless tests), never through the global `document`, so the Screens run under `deno test` too.
 *
 * @module
 */

import type { UiDocument, UiElement, UiRuntime } from "@toyart/engine";

/** The document the UI creates elements in; throws when the Game has none (headless without a fake). */
export function uiDocument(ui: UiRuntime): UiDocument {
  if (ui.document === null) {
    throw new Error(
      "The demo's UI needs a document: headless tests pass createGame({ ui: { document } }).",
    );
  }
  return ui.document;
}

/** An element with classes and, when given, the String Table key of its text. */
export function textElement(
  ui: UiRuntime,
  tagName: string,
  className: string,
  key?: string,
): UiElement {
  const element = uiDocument(ui).createElement(tagName);
  if (className !== "") element.setAttribute("class", className);
  if (key !== undefined) element.setAttribute("data-toy-text", key);
  return element;
}

/** A `<button type="button">` labelled by `key` that runs `onClick` (mouse, touch, Enter, south button). */
export function menuButton(
  ui: UiRuntime,
  key: string,
  onClick: () => void,
  className = "toy-button",
): UiElement {
  const button = textElement(ui, "button", className, key);
  button.setAttribute("type", "button");
  button.addEventListener("click", () => onClick());
  return button;
}

/** A `<ul class="toy-list" role="list">` with one `<li>` per item. */
export function menuList(ui: UiRuntime, items: readonly UiElement[]): UiElement {
  const list = textElement(ui, "ul", "toy-list");
  list.setAttribute("role", "list");
  for (const item of items) {
    const entry = uiDocument(ui).createElement("li");
    entry.append(item);
    list.append(entry);
  }
  return list;
}

/**
 * A `<toy-glyph>` for `action` on the Active Device. `label`: "full" (the `<toy-glyph>` default)
 * when the Glyph stands alone and must name both Action and control ("Jump: Space"); "control" next
 * to a visible Action name (screen readers hear "Jump" and "Space" once each); "none" only when the
 * words around it already name the control too (decorative).
 */
export function actionGlyph(
  ui: UiRuntime,
  action: string,
  label: "full" | "control" | "none",
): UiElement {
  const glyph = uiDocument(ui).createElement("toy-glyph");
  glyph.setAttribute("action", action);
  glyph.setAttribute("label", label);
  return glyph;
}
