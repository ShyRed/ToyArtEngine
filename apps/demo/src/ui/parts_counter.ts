/**
 * The HUD parts counter: "4 parts of 14" (German "4 Teile von 14") in the top-right Overlay Slot.
 * `hudCounter` re-reads `progress` once per Frame and writes the text only when the count or the
 * language changed, so collecting a gear costs one DOM write.
 *
 * @module
 */

import { hudCounter, type UiElement, type UiRuntime } from "@toyart/engine";
import { DEMO_GEAR_COUNT } from "../progress.ts";
import { uiDocument } from "./menu_elements.ts";

/** Element id of the counter (tests and the page's CSS find it by this id). */
export const PARTS_COUNTER_ID = "parts-counter";

/** Mounts the counter; returns the function that removes it. */
export function mountPartsCounter(ui: UiRuntime): () => void {
  const counter = hudCounter(ui, {
    key: "hud.parts", // "{count, plural, one {# part} other {# parts}} of {max}"
    count: (world) => world.resource("progress").collected.size,
    max: () => DEMO_GEAR_COUNT,
    icon: gearIcon(ui),
    label: "demo.parts", // the Bound's name in logs and automation (boundWrites)
  });
  counter.element.id = PARTS_COUNTER_ID;
  const unmount = ui.mount("top-right", counter.element);
  return () => {
    unmount();
    counter.dispose();
  };
}

const SVG = "http://www.w3.org/2000/svg";
/** A toy gear with eight teeth and a hole, 24 × 24. */
const GEAR_PATH =
  "M19.4 8.9L19.9 10.6L22.4 10.8L22.4 13.2L19.9 13.4L19.4 15.1L18.5 16.6L20.2 18.5L18.5 20.2L16.6 18.5L15.1 19.4L13.4 19.9L13.2 22.4L10.8 22.4L10.6 19.9L8.9 19.4L7.4 18.5L5.5 20.2L3.8 18.5L5.5 16.6L4.6 15.1L4.1 13.4L1.6 13.2L1.6 10.8L4.1 10.6L4.6 8.9L5.5 7.4L3.8 5.5L5.5 3.8L7.4 5.5L8.9 4.6L10.6 4.1L10.8 1.6L13.2 1.6L13.4 4.1L15.1 4.6L16.6 5.5L18.5 3.8L20.2 5.5L18.5 7.4Z" +
  "M12 8.6a3.4 3.4 0 1 0 0 6.8a3.4 3.4 0 1 0 0-6.8Z";

/** The counter's icon (decorative: the text says what it counts). */
function gearIcon(ui: UiRuntime): UiElement {
  const document = uiDocument(ui);
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "24");
  svg.setAttribute("height", "24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", GEAR_PATH);
  path.setAttribute("fill", "var(--toy-color-warning, #e2a93b)");
  path.setAttribute("fill-rule", "evenodd");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1");
  svg.append(path);
  return svg;
}
