/**
 * DOM writers (UI-02, M05 contract §5.1): `ui.text`, `ui.attribute`, `ui.toggleClass`,
 * `ui.styleVariable` and `ui.hidden` bind a selector to one DOM target and write it in the flush's
 * write pass only when the value changed (I1). Each writer is one Bound watched with
 * `{ immediate: true }`.
 *
 * @module
 */

import type { BindOptions, Bound, Selector } from "../bindings/bound.ts";
import type { UiPartDeps } from "../ui_runtime.ts";
import type { UiElement, UiText } from "./ui_dom.ts";

/** A text target: a Text node (writes .data) or an element (writes its single Text child's .data). */
export type TextTarget = UiText | UiElement;

/** The writer methods of the runtime. */
export interface UiWriters {
  /** Writes the selector's value as text; numbers use localization.formatNumber. */
  text(
    target: TextTarget,
    selector: Selector<string | number>,
    options?: BindOptions<string | number>,
  ): Bound<string | number>;
  /** Sets (string/number) or removes (null/false) an attribute; true writes "". */
  attribute(
    target: UiElement,
    name: string,
    selector: Selector<string | number | boolean | null>,
    options?: BindOptions<string | number | boolean | null>,
  ): Bound<string | number | boolean | null>;
  /** Adds the class while the selector returns true. */
  toggleClass(
    target: UiElement,
    className: string,
    selector: Selector<boolean>,
    options?: BindOptions<boolean>,
  ): Bound<boolean>;
  /** Sets a CSS property or custom property (name starting "--") via style.setProperty; null removes it. */
  styleVariable(
    target: UiElement,
    property: string,
    selector: Selector<string | number | null>,
    options?: BindOptions<string | number | null>,
  ): Bound<string | number | null>;
  /** Sets the `hidden` attribute while the selector returns true. */
  hidden(
    target: UiElement,
    selector: Selector<boolean>,
    options?: BindOptions<boolean>,
  ): Bound<boolean>;
}

/** True for a Text node target (it has `data` and no `tagName`). */
function isTextNode(target: TextTarget): target is UiText {
  return !("tagName" in target);
}

/** True when the element's only child is a Text node (`text` writes it instead of replacing it). */
function soleTextChild(element: UiElement): UiText | null {
  const child = element.firstChild;
  if (child === null || element.childNodes.length !== 1 || "tagName" in child) return null;
  return "data" in child ? child as UiText : null;
}

/** Creates the writers of one runtime. */
export function createWriters(deps: UiPartDeps): UiWriters {
  const ui = deps.ui;
  /** The function that writes a text target: the Text node itself, or the element's own Text child. */
  const textWriterOf = (target: TextTarget): (data: string) => void => {
    if (isTextNode(target)) return (data) => (target.data = data);
    let node: UiText | null = null;
    return (data) => {
      if (node !== null) {
        node.data = data;
        return;
      }
      node = soleTextChild(target);
      if (node !== null) {
        node.data = data;
      } else if (deps.document === null) {
        target.textContent = data; // no document to create the Text node in
      } else {
        node = deps.document.createTextNode(data);
        target.replaceChildren(node);
      }
    };
  };
  return {
    text(target, selector, options) {
      const write = textWriterOf(target);
      // A number is formatted with the locale: a locale switch counts as a change of a number
      // value (one more write in that flush, never two, I1), a string ignores it.
      const same = options?.equals ?? Object.is;
      let formattedAt = ui.localization.version;
      const equals = (previous: string | number, next: string | number): boolean => {
        const version = ui.localization.version;
        if (typeof next === "number" && version !== formattedAt) {
          formattedAt = version;
          return false;
        }
        if (same(previous, next)) return true;
        formattedAt = version;
        return false;
      };
      const bound = ui.bind(selector, { label: options?.label, equals });
      bound.watch((value) => {
        write(typeof value === "number" ? ui.localization.formatNumber(value) : value);
      }, { immediate: true });
      return bound;
    },
    attribute(target, name, selector, options) {
      const bound = ui.bind(selector, options);
      bound.watch((value) => {
        if (value === null || value === false) target.removeAttribute(name);
        else target.setAttribute(name, value === true ? "" : String(value));
      }, { immediate: true });
      return bound;
    },
    toggleClass(target, className, selector, options) {
      const bound = ui.bind(selector, options);
      bound.watch((on) => {
        target.classList.toggle(className, on);
      }, { immediate: true });
      return bound;
    },
    styleVariable(target, property, selector, options) {
      const bound = ui.bind(selector, options);
      bound.watch((value) => {
        if (value === null) target.style.removeProperty(property);
        else target.style.setProperty(property, String(value));
      }, { immediate: true });
      return bound;
    },
    hidden(target, selector, options) {
      const bound = ui.bind(selector, options);
      bound.watch((on) => {
        target.toggleAttribute("hidden", on);
      }, { immediate: true });
      return bound;
    },
  };
}
