/**
 * The DOM of the touch runtime (INP-10; M18 contract §12.3, §12.5): one `.toy-touch` root in the
 * Overlay's `touch` layer with a `.toy-touch-stick` (and `.toy-touch-knob`), a real
 * `<button class="toy-touch-button">` or a `.toy-touch-zone` per Touch Control. Each control
 * carries `--toy-touch-size` (diameter) and `--toy-touch-opacity`; positions sit inside the
 * `--toy-safe-*` insets as fractions of the safe viewport. Colours come from `ui`'s `touch_css.ts`;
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

/** CSS px per rem the stick radius assumes (the Overlay's root font size). */
export const REM_PX = 16;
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
  let editing = false;

  const place = (entry: TouchControlElement): void => {
    const { control, element } = entry;
    element.style.left = `calc(var(--toy-safe-left, 0px) + ${SAFE_WIDTH} * ${control.x})`;
    element.style.top = `calc(var(--toy-safe-top, 0px) + ${SAFE_HEIGHT} * ${control.y})`;
  };
  for (const entry of controls) place(entry);

  return {
    root,
    controls,
    setStick(index, at, knobX, knobY) {
      const entry = controls[index];
      if (at === null) place(entry);
      else {
        entry.element.style.left = `${at.x}px`;
        entry.element.style.top = `${at.y}px`;
      }
      const travel = entry.control.sizeRem * REM_PX * KNOB_TRAVEL;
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
    },
    moveTo(index, x, y) {
      const element = controls[index].element;
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
    },
    remove() {
      root.remove();
    },
  };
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
