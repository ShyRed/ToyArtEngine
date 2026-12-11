/**
 * The DOM of the touch runtime (INP-10; M18 contract §12.3, §12.5): one `.toy-touch` root in the
 * Overlay's `touch` layer with a `.toy-touch-stick` (and `.toy-touch-knob`), a real
 * `<button class="toy-touch-button">` or a `.toy-touch-zone` per Touch Control. Each control
 * carries `--toy-touch-size` (diameter) and `--toy-touch-opacity`; positions sit inside the
 * `--toy-safe-*` insets as fractions of the safe viewport, sticks and buttons wholly inside them. Colours come from `ui`'s `touch_css.ts`;
 * the inline styles here are only the geometry, so the controls work before that CSS loads.
 *
 * Zones only show while editing (they pass touches through to the canvas, where `touch_zones.ts`
 * reads them); buttons no active Action uses carry `data-toy-unbound` and are hidden.
 *
 * Internal module of the lazy `@toyart/input/touch` entry.
 *
 * @module
 */

import type { ResolvedTouchControl, ResolvedTouchLayout } from "./resolve_touch_layout.ts";

/** CSS px per rem when the root font size cannot be read (headless, no `getComputedStyle`). */
export const FALLBACK_REM_PX = 16;
/** Knob travel at full tilt, as a fraction of the stick diameter. */
const KNOB_TRAVEL = 0.3;

const SAFE_WIDTH = "(100% - var(--toy-safe-left, 0px) - var(--toy-safe-right, 0px))";
const SAFE_HEIGHT = "(100% - var(--toy-safe-top, 0px) - var(--toy-safe-bottom, 0px))";

/** The element of one control and the data the runtime keeps next to it. */
export interface TouchControlElement {
  readonly control: ResolvedTouchControl;
  readonly element: HTMLElement;
  /** Sticks: the knob. */
  readonly knob: HTMLElement | null;
}

/** The mounted controls. */
export interface TouchView {
  readonly root: HTMLElement;
  readonly controls: readonly TouchControlElement[];
  /**
   * CSS px per rem, read from the root element's computed font size when mounted: the unit the
   * controls' `--toy-touch-size` resolves against, so stick radius and knob travel match the ring.
   */
  readonly remPx: number;
  /** Places a stick at a layer point (px; null = its layout position) and moves its knob. */
  setStick(index: number, at: { x: number; y: number } | null, knobX: number, knobY: number): void;
  /** Hides or shows a button whose binding no active Action uses. */
  setUnbound(index: number, unbound: boolean): void;
  /** Customisation mode: every control takes pointers and zones show. */
  setEditing(on: boolean): void;
  /** Moves a control's centre to a layer point in px while it is dragged. */
  moveTo(index: number, x: number, y: number): void;
  remove(): void;
}

/** Builds the view of `layout` in `layer`. */
export function mountTouchView(
  layer: HTMLElement,
  layout: ResolvedTouchLayout,
  label: (control: ResolvedTouchControl) => string,
): TouchView {
  const document = layer.ownerDocument;
  const root = document.createElement("div");
  root.setAttribute("class", "toy-touch");
  root.setAttribute("data-toyart-touch-controls", "");
  root.setAttribute("data-toy-perspective", layout.perspective);
  root.setAttribute("data-toy-mirrored", String(layout.mirrored));
  root.style.cssText = "position:absolute;inset:0;pointer-events:none;user-select:none;" +
    "-webkit-user-select:none;";
  const controls: TouchControlElement[] = [];
  for (const control of layout.controls) {
    const entry = createControl(document, control, label(control));
    controls.push(entry);
    root.appendChild(entry.element);
  }
  layer.appendChild(root);
  const remPx = rootRemPx(document);
  let editing = false;

  const place = (entry: TouchControlElement): void => {
    const { control, element } = entry;
    element.style.left = layoutPosition("left", "right", SAFE_WIDTH, control);
    element.style.top = layoutPosition("top", "bottom", SAFE_HEIGHT, control);
  };
  for (const entry of controls) place(entry);
  const menuCorner = watchReserves(layer, root, controls);

  return {
    root,
    controls,
    remPx,
    setStick(index, at, knobX, knobY) {
      const entry = controls[index];
      if (at === null) place(entry);
      else {
        entry.element.style.left = `${at.x}px`;
        entry.element.style.top = `${at.y}px`;
      }
      const travel = entry.control.sizeRem * remPx * KNOB_TRAVEL;
      if (entry.knob !== null) {
        entry.knob.style.transform = `translate(calc(-50% + ${knobX * travel}px), ` +
          `calc(-50% + ${-knobY * travel}px))`;
      }
      entry.element.setAttribute("data-toy-active", String(at !== null));
    },
    setUnbound(index, unbound) {
      const element = controls[index].element;
      if (unbound) element.setAttribute("data-toy-unbound", "");
      else element.removeAttribute("data-toy-unbound");
      showIf(element, !unbound || editing);
      menuCorner.measure();
    },
    setEditing(on) {
      editing = on;
      if (on) root.setAttribute("data-toy-editing", "");
      else root.removeAttribute("data-toy-editing");
      for (const entry of controls) {
        const { control, element } = entry;
        const zone = control.kind === "lookZone" || control.kind === "swipeZone";
        element.style.pointerEvents = on || control.kind === "button" ||
            (control.kind === "stick" && control.stick?.mode === "fixed")
          ? "auto"
          : "none";
        if (zone) showIf(element, on);
        else showIf(element, on || !element.hasAttribute("data-toy-unbound"));
        if (!on) place(entry);
      }
      if (!on) menuCorner.measure();
    },
    moveTo(index, x, y) {
      const element = controls[index].element;
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
    },
    remove() {
      menuCorner.stop();
      root.remove();
    },
  };
}

/**
 * The CSS `left` or `top` of a control's layout position: its fraction of the safe viewport. A
 * stick or button is centred there, so its centre is clamped to half its size inside the safe
 * edges; a layout made on a large screen (the default menu button sits at 0.95, 0.06) then still
 * keeps the whole control inside the insets of a small phone. Zones are placed by their top-left.
 */
export function layoutPosition(
  start: "left" | "top",
  end: "right" | "bottom",
  safeSize: string,
  control: Pick<ResolvedTouchControl, "kind" | "x" | "y">,
): string {
  const fraction = start === "left" ? control.x : control.y;
  const position = `calc(var(--toy-safe-${start}, 0px) + ${safeSize} * ${fraction})`;
  if (control.kind === "lookZone" || control.kind === "swipeZone") return position;
  const half = "var(--toy-touch-size) / 2";
  return `clamp(calc(var(--toy-safe-${start}, 0px) + ${half}), ${position}, ` +
    `calc(100% - var(--toy-safe-${end}, 0px) - ${half}))`;
}

/** Space between the highest bottom control and the HUD slots above it, px. */
const BOTTOM_RESERVE_GAP_PX = 8;

/**
 * The space the touch controls take from the HUD, measured whenever the touch layer resizes, a
 * control shows or hides, or customisation ends; without `ResizeObserver` (headless) nothing is
 * measured.
 *
 * - The menu button's corner: a menu button (`Touch.Menu`) in the top half carries
 *   `data-toy-corner="top-left"` or `"top-right"`, and its bottom edge from the top of the touch
 *   layer is written as `--toy-touch-menu-bottom` on the Overlay root. `TOUCH_CSS` starts that
 *   corner's HUD slot below it, as the slot used to start below the M05 pause button the menu
 *   button replaces.
 * - The bottom reserve: the distance from the layer's bottom edge to the top of the highest shown
 *   stick or button in the bottom half, plus {@link BOTTOM_RESERVE_GAP_PX}, is written as
 *   `--toy-touch-reserve-bottom`; the Overlay's slots end above it instead of at the fixed 168 px
 *   (a stick of 6 rem at 80 % of a 844 px phone reaches about 270 px up).
 */
function watchReserves(
  layer: HTMLElement,
  root: HTMLElement,
  controls: readonly TouchControlElement[],
): { measure(): void; stop(): void } {
  const menu = controls.find((entry) =>
    entry.control.binding === "Touch.Menu" && entry.control.y < 0.5
  );
  const bottomControls = controls.filter((entry) =>
    (entry.control.kind === "stick" || entry.control.kind === "button") && entry.control.y >= 0.5
  );
  const overlayRoot = (layer.parentElement as HTMLElement | null | undefined) ?? null;
  const Observer = (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
  if (overlayRoot === null || Observer === undefined) return { measure() {}, stop() {} };
  if (menu !== undefined) {
    menu.element.setAttribute("data-toy-corner", menu.control.x < 0.5 ? "top-left" : "top-right");
  }
  const measure = (): void => {
    const layerBox = root.getBoundingClientRect();
    const menuBox = menu?.element.getBoundingClientRect();
    // A hidden menu button keeps no corner reserve (TOUCH_CSS checks unbound).
    if (menuBox !== undefined && menuBox.height > 0) {
      const bottom = menuBox.top + menuBox.height - layerBox.top;
      overlayRoot.style.setProperty("--toy-touch-menu-bottom", `${bottom}px`);
    }
    let highest = Number.POSITIVE_INFINITY;
    for (const entry of bottomControls) {
      const box = entry.element.getBoundingClientRect();
      if (box.height > 0) highest = Math.min(highest, box.top);
    }
    if (highest === Number.POSITIVE_INFINITY) {
      overlayRoot.style.removeProperty("--toy-touch-reserve-bottom");
    } else {
      const reserve = layerBox.top + layerBox.height - highest + BOTTOM_RESERVE_GAP_PX;
      overlayRoot.style.setProperty("--toy-touch-reserve-bottom", `${reserve}px`);
    }
  };
  const observer = new Observer(measure);
  observer.observe(root);
  return {
    measure,
    stop() {
      observer.disconnect();
      overlayRoot.style.removeProperty("--toy-touch-menu-bottom");
      overlayRoot.style.removeProperty("--toy-touch-reserve-bottom");
    },
  };
}

/**
 * CSS px per rem in `document`: the computed font size of its root element (a browser default
 * of 20 px or `html { font-size: 125% }` makes it 20), or {@link FALLBACK_REM_PX} when unreadable.
 */
export function rootRemPx(document: Document): number {
  const root = document.documentElement as Element | null | undefined;
  const view = document.defaultView as Window | null | undefined;
  if (root == null || view == null || typeof view.getComputedStyle !== "function") {
    return FALLBACK_REM_PX;
  }
  const px = Number.parseFloat(view.getComputedStyle(root).fontSize);
  return Number.isFinite(px) && px > 0 ? px : FALLBACK_REM_PX;
}

function showIf(element: HTMLElement, visible: boolean): void {
  element.style.display = visible ? "" : "none";
}

function createControl(
  document: Document,
  control: ResolvedTouchControl,
  text: string,
): TouchControlElement {
  const zone = control.kind === "lookZone" || control.kind === "swipeZone";
  const element = document.createElement(control.kind === "button" ? "button" : "div");
  element.setAttribute("data-toy-control", control.id);
  element.style.setProperty("--toy-touch-opacity", String(control.opacity));
  element.style.opacity = "var(--toy-touch-opacity)";
  element.style.position = "absolute";
  element.style.touchAction = "none";
  if (zone) {
    element.setAttribute("class", "toy-touch-zone");
    element.setAttribute("data-toy-zone", control.kind);
    element.style.width = `calc(${SAFE_WIDTH} * ${control.width})`;
    element.style.height = `calc(${SAFE_HEIGHT} * ${control.height})`;
    element.style.pointerEvents = "none";
    element.style.display = "none";
    return { control, element, knob: null };
  }
  element.style.setProperty("--toy-touch-size", `${control.sizeRem}rem`);
  element.style.width = "var(--toy-touch-size)";
  element.style.height = "var(--toy-touch-size)";
  element.style.transform = "translate(-50%, -50%)";
  element.style.borderRadius = "50%";
  element.setAttribute("aria-label", text);
  if (control.kind === "button") {
    const button = element as HTMLButtonElement;
    button.type = "button";
    element.setAttribute("class", "toy-touch-button");
    const short = buttonText(control);
    element.setAttribute("data-toyart-touch-button", short);
    element.setAttribute("data-toy-binding", control.binding ?? "");
    if (control.labelKey !== null) element.setAttribute("data-toy-label", control.labelKey);
    element.textContent = short;
    element.style.pointerEvents = "auto";
    element.style.padding = "0";
    return { control, element, knob: null };
  }
  element.setAttribute("class", "toy-touch-stick");
  element.setAttribute("data-toyart-touch-stick", "");
  element.setAttribute("role", "presentation");
  element.style.pointerEvents = control.stick?.mode === "fixed" ? "auto" : "none";
  const knob = document.createElement("div");
  knob.setAttribute("class", "toy-touch-knob");
  knob.setAttribute("data-toyart-touch-knob", "");
  knob.style.position = "absolute";
  knob.style.left = "50%";
  knob.style.top = "50%";
  knob.style.width = "40%";
  knob.style.height = "40%";
  knob.style.borderRadius = "50%";
  knob.style.transform = "translate(-50%, -50%)";
  element.appendChild(knob);
  return { control, element, knob };
}

/** The short text a button shows: its letter, or "II" for the menu button. */
function buttonText(control: ResolvedTouchControl): string {
  const binding = control.binding ?? "";
  if (binding === "Touch.Menu") return "II";
  return binding.startsWith("Touch.Button") ? binding.slice("Touch.Button".length) : binding;
}
