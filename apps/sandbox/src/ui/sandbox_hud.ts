/**
 * The sandbox HUD (M05 contract §16.6, UI-05): the gear counter in `top-left` (the roadmap's "coin
 * counter"; the sandbox's collectible is the gear) and three hearts in `top-right`.
 *
 * Both are derived from the existing `sandboxProgress` Resource: the counter shows `gears`, the
 * hearts show `3 - splashes` (one heart per pond visit, never below zero). No simulation state is
 * added, so no Input Recording or State Hash changes.
 *
 * The counter's Bound carries the label {@link GEAR_COUNTER_LABEL}, which the e2e mutation count
 * reads through `__toyart.boundWrites`.
 *
 * @module
 */

import {
  hudCounter,
  hudHearts,
  type UiDocument,
  type UiElement,
  type UiRuntime,
} from "@toyart/engine";

/** Label of the gear counter's Bound (`boundWrites("sandbox.gears")` in the e2e mutation count). */
export const GEAR_COUNTER_LABEL = "sandbox.gears";

/** Hearts a Player starts with. */
export const SANDBOX_MAX_HEARTS = 3;

/** One gear outline with eight teeth around a hub (24 × 24 view box). */
const GEAR_PATH = "M10.5 2h3l.5 2.6a8 8 0 0 1 2 .8l2.2-1.5 2.1 2.1-1.5 2.2a8 8 0 0 1 .8 2l2.6.5v3" +
  "l-2.6.5a8 8 0 0 1-.8 2l1.5 2.2-2.1 2.1-2.2-1.5a8 8 0 0 1-2 .8l-.5 2.6h-3l-.5-2.6a8 8 0 0 1-2-.8" +
  "l-2.2 1.5-2.1-2.1 1.5-2.2a8 8 0 0 1-.8-2L2 13.5v-3l2.6-.5a8 8 0 0 1 .8-2L3.9 5.8 6 3.7l2.2 1.5" +
  "a8 8 0 0 1 2-.8zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/** The decorative gear icon shown before the counter text (the text names the gears). */
export function gearIcon(document: UiDocument): UiElement {
  const svg = document.createElementNS(SVG_NAMESPACE, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "28");
  svg.setAttribute("height", "28");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(SVG_NAMESPACE, "path");
  path.setAttribute("d", GEAR_PATH);
  // CSS custom properties work in style declarations, not in SVG presentation attributes.
  path.setAttribute(
    "style",
    "fill: var(--toy-color-warning, #e8a33d); stroke: var(--toy-color-border, #3b3552)",
  );
  path.setAttribute("stroke-width", "1.2");
  path.setAttribute("fill-rule", "evenodd");
  svg.append(path);
  return svg;
}

/** Mounts the gear counter and the hearts; returns the function that removes both. */
export function mountSandboxHud(ui: UiRuntime): () => void {
  const document = ui.document;
  if (document === null) return () => {}; // headless without a fake document: nothing to show
  const gears = hudCounter(ui, {
    key: "hud.gears",
    count: (world) => world.resource("sandboxProgress").gears,
    icon: gearIcon(document),
    label: GEAR_COUNTER_LABEL,
  });
  gears.element.setAttribute("data-toy-hud", "gears");
  const hearts = hudHearts(ui, {
    value: (world) => Math.max(0, SANDBOX_MAX_HEARTS - world.resource("sandboxProgress").splashes),
    max: () => SANDBOX_MAX_HEARTS,
    label: "sandbox.hearts",
  });
  hearts.element.setAttribute("data-toy-hud", "hearts");
  const unmountGears = ui.mount("top-left", gears.element);
  const unmountHearts = ui.mount("top-right", hearts.element);
  return () => {
    unmountHearts();
    unmountGears();
    hearts.dispose();
    gears.dispose();
  };
}
