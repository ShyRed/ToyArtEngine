/**
 * `<toy-glyph>` (UI-13, M05 contract §9.4): the custom element that shows the Glyph of an Action's
 * control on the Active Device (of the Local Player in its `player` attribute, M20 §5). The element class is created inside {@link defineToyGlyphElement}
 * (importing `@toyart/ui` never touches `HTMLElement`) and forwards to `bindGlyph`.
 *
 * Page-global state (I8 exception 2): the `WeakMap` from Overlay roots to their runtimes, filled
 * when an Overlay attaches; entries die with their roots.
 *
 * @module
 */

import type { UiElement } from "../dom/ui_dom.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import { bindGlyph, type GlyphAttributes } from "./bind_glyph.ts";

/** Overlay root -> its runtime (the second page-global exception of I8). */
const runtimesByRoot = new WeakMap<object, UiRuntime>();

/** Registers an attached Overlay root (the Glyph part calls it at attach). */
export function registerOverlayRuntime(root: UiElement, ui: UiRuntime): void {
  runtimesByRoot.set(root, ui);
}

/** Drops an Overlay root's registration (detach). */
export function unregisterOverlayRuntime(root: UiElement): void {
  runtimesByRoot.delete(root);
}

/** The runtime of the closest `[data-toyart-overlay]` around `element`, or null. */
export function runtimeForElement(element: UiElement): UiRuntime | null {
  const root = element.closest("[data-toyart-overlay]");
  return root === null ? null : runtimesByRoot.get(root) ?? null;
}

/** The element's attributes as bindGlyph reads them. */
function attributesOf(element: Element): GlyphAttributes {
  return {
    action: element.getAttribute("action"),
    control: element.getAttribute("control"),
    device: element.getAttribute("device"),
    label: element.getAttribute("label"),
    player: element.getAttribute("player"),
  };
}

/**
 * Defines <toy-glyph> on a CustomElementRegistry once (idempotent). The engine calls it at start().
 * The element class is created inside this call (importing @toyart/ui never touches HTMLElement).
 * `resolveUi` lets a host outside an Overlay (the M08 editor's key-binding panel) supply the runtime
 * for an element; the default looks up the closest `[data-toyart-overlay]`.
 */
export function defineToyGlyphElement(
  registry: CustomElementRegistry,
  options?: { readonly resolveUi?: (element: Element) => UiRuntime | null },
): void {
  if (registry.get("toy-glyph") !== undefined) return;
  const resolveUi = options?.resolveUi ??
    ((element: Element) => runtimeForElement(element as unknown as UiElement));
  class ToyGlyphElement extends HTMLElement {
    static observedAttributes = ["action", "control", "device", "label", "player"];
    #binding: ReturnType<typeof bindGlyph> | null = null;

    connectedCallback(): void {
      this.#binding = bindGlyph(resolveUi(this), this as unknown as UiElement, attributesOf(this));
    }

    disconnectedCallback(): void {
      this.#binding?.dispose();
      this.#binding = null;
    }

    attributeChangedCallback(): void {
      this.#binding?.update(attributesOf(this));
    }
  }
  registry.define("toy-glyph", ToyGlyphElement);
}
