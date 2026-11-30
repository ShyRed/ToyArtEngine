/**
 * The fixed element structure under an Overlay root (M05 contract §4.1): the `<style
 * data-toyart-ui>` sheet and the seven layers in z-order, with the nine HUD Overlay Slots in the
 * `hud` grid, the `modal` slot as its own layer, and the `toast` slot plus the two persistent live
 * regions in the `toast` layer.
 *
 * @module
 */

import type { UiDocument, UiElement } from "../dom/ui_dom.ts";
import {
  OVERLAY_LAYERS,
  OVERLAY_SLOTS,
  type OverlayLayerName,
  type OverlaySlotName,
} from "./slot_names.ts";

/** What {@link buildOverlayStructure} created. */
export interface OverlayStructure {
  /** The root's new children, in DOM order (the style element first). */
  readonly created: readonly UiElement[];
  readonly layers: ReadonlyMap<OverlayLayerName, UiElement>;
  readonly slots: ReadonlyMap<OverlaySlotName, UiElement>;
  readonly politeRegion: UiElement;
  readonly assertiveRegion: UiElement;
}

/** The nine edge and center slots of the `hud` grid, in DOM order. */
const HUD_SLOTS: readonly OverlaySlotName[] = OVERLAY_SLOTS.slice(0, 9);

/** Builds the structure in `document` (nothing is attached yet). */
export function buildOverlayStructure(document: UiDocument, css: string): OverlayStructure {
  const element = (tag: string, attributes: Readonly<Record<string, string>>): UiElement => {
    const created = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
    return created;
  };
  const slots = new Map<OverlaySlotName, UiElement>();
  const layers = new Map<OverlayLayerName, UiElement>();

  const style = element("style", { "data-toyart-ui": "" });
  style.textContent = css;
  layers.set("world", element("div", { "data-toy-layer": "world" }));
  const hud = element("div", { "data-toy-layer": "hud", class: "toy-slots" });
  for (const name of HUD_SLOTS) {
    const slot = element("div", { "data-toy-slot": name });
    slots.set(name, slot);
    hud.append(slot);
  }
  layers.set("hud", hud);
  layers.set("touch", element("div", { "data-toy-layer": "touch" }));
  layers.set(
    "fade",
    element("div", { "data-toy-layer": "fade", "data-toyart-slot": "engine-fade" }),
  );
  const modal = element("div", { "data-toy-slot": "modal", "data-toy-layer": "modal" });
  slots.set("modal", modal);
  layers.set("modal", modal);
  const toastLayer = element("div", { "data-toy-layer": "toast" });
  const toast = element("div", { "data-toy-slot": "toast" });
  slots.set("toast", toast);
  const politeRegion = element("div", {
    class: "toy-visually-hidden",
    "data-toy-announce": "polite",
    "aria-live": "polite",
  });
  const assertiveRegion = element("div", {
    class: "toy-visually-hidden",
    "data-toy-announce": "assertive",
    role: "alert",
  });
  toastLayer.append(toast, politeRegion, assertiveRegion);
  layers.set("toast", toastLayer);
  layers.set("dev", element("div", { "data-toy-layer": "dev" }));
  // M08 §19: the in-game editor mounts here, above everything else (its root sets pointer events).
  layers.set("editor", element("div", { "data-toy-layer": "editor" }));

  const created = [style, ...OVERLAY_LAYERS.map((name) => layers.get(name)!)];
  return { created, layers, slots, politeRegion, assertiveRegion };
}
