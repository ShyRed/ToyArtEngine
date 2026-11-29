/**
 * On-screen touch stick and buttons in the Overlay (the `touchControls` option).
 *
 * HTML, never drawn into the canvas (AGENTS.md: UI is HTML/CSS in Overlay slots):
 *
 * - `div[data-toyart-touch-controls]` covers the Overlay and lets touches through
 *   (`pointer-events: none`), so drags still reach the canvas for Touch.Stick and Touch.Drag;
 * - `div[data-toyart-touch-stick]` with a knob shows the Touch.Stick value (drawn only);
 * - `button[data-toyart-touch-button="A"|"B"]` feed `Touch.ButtonA` / `Touch.ButtonB` while any
 *   finger is on them.
 *
 * Since M05 the engine mounts them in the ui Overlay's `touch` layer, and the stick and buttons sit
 * inside the safe-area insets: their offsets are `calc(var(--toy-safe-*, 0px) + N px)` rather than
 * fixed pixels, because absolutely positioned children ignore a parent's padding (contract §4.4).
 *
 * @module
 */

import type { InputRuntime } from "../input_runtime.ts";

/** What the touch adapter and attachDevices need from the controls. */
export interface TouchControls {
  /** True when the controls are in the Overlay. */
  readonly visible: boolean;
  /** Move the stick knob (x, y in -1..1, y+ = up); inactive recentres it. */
  setStick(x: number, y: number, active: boolean): void;
  /** Remove every node and listener the controls added and release their buttons. */
  detach(): void;
}

/** Knob travel in CSS pixels at full tilt. */
const KNOB_TRAVEL = 36;

const ROOT_STYLE = "position:absolute;inset:0;pointer-events:none;user-select:none;" +
  "-webkit-user-select:none;touch-action:none;";
const STICK_STYLE = "position:absolute;left:calc(var(--toy-safe-left, 0px) + 24px);" +
  "bottom:calc(var(--toy-safe-bottom, 0px) + 24px);width:120px;height:120px;" +
  "border-radius:50%;background:rgba(255,255,255,0.18);border:2px solid rgba(255,255,255,0.45);" +
  "opacity:0.6;";
const KNOB_STYLE = "position:absolute;left:36px;top:36px;width:48px;height:48px;" +
  "border-radius:50%;background:rgba(255,255,255,0.7);";
const BUTTON_STYLE = "position:absolute;width:72px;height:72px;border-radius:50%;" +
  "border:2px solid rgba(255,255,255,0.6);background:rgba(255,255,255,0.25);color:#fff;" +
  "font:600 22px system-ui,sans-serif;pointer-events:auto;touch-action:none;padding:0;";

/** Placement of the two buttons: A bottom right, B up and to the left of it. */
const BUTTONS: readonly {
  readonly label: "A" | "B";
  readonly id: string;
  readonly place: string;
}[] = [
  {
    label: "A",
    id: "Touch.ButtonA",
    place: "right:calc(var(--toy-safe-right, 0px) + 24px);" +
      "bottom:calc(var(--toy-safe-bottom, 0px) + 32px);",
  },
  {
    label: "B",
    id: "Touch.ButtonB",
    place: "right:calc(var(--toy-safe-right, 0px) + 112px);" +
      "bottom:calc(var(--toy-safe-bottom, 0px) + 72px);",
  },
];

/** The part of a PointerEvent a button reads. */
interface ButtonPointerEventLike {
  readonly pointerId: number;
  preventDefault(): void;
}

/** Decide whether the controls show: "on" always, "off" never, "auto" on touch devices. */
export function touchControlsVisible(
  mode: "auto" | "on" | "off",
  isTouchDevice: boolean,
): boolean {
  return mode === "on" || (mode === "auto" && isTouchDevice);
}

/**
 * Add the controls to `overlay` when {@link touchControlsVisible} says so (and the overlay exists).
 * Returns a handle that is a no-op when they are hidden.
 */
export function attachTouchControls(
  input: InputRuntime,
  overlay: HTMLElement | null,
  mode: "auto" | "on" | "off",
  isTouchDevice: boolean,
): TouchControls {
  if (overlay === null || !touchControlsVisible(mode, isTouchDevice)) {
    return { visible: false, setStick() {}, detach() {} };
  }
  const document = overlay.ownerDocument;
  const root = document.createElement("div");
  root.setAttribute("data-toyart-touch-controls", "");
  root.style.cssText = ROOT_STYLE;

  const stick = document.createElement("div");
  stick.setAttribute("data-toyart-touch-stick", "");
  stick.style.cssText = STICK_STYLE;
  const knob = document.createElement("div");
  knob.setAttribute("data-toyart-touch-knob", "");
  knob.style.cssText = KNOB_STYLE;
  stick.appendChild(knob);
  root.appendChild(stick);

  const disposers: (() => void)[] = [];
  for (const { label, id, place } of BUTTONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("data-toyart-touch-button", label);
    button.setAttribute("aria-label", `Button ${label}`);
    button.style.cssText = BUTTON_STYLE + place;
    disposers.push(wireButton(input, button, id));
    root.appendChild(button);
  }
  overlay.appendChild(root);

  let attached = true;
  return {
    visible: true,
    setStick(x, y, active) {
      if (!attached) return;
      const dx = active ? x * KNOB_TRAVEL : 0;
      const dy = active ? -y * KNOB_TRAVEL : 0;
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      stick.style.opacity = active ? "1" : "0.6";
    },
    detach() {
      if (!attached) return;
      attached = false;
      for (const dispose of disposers) dispose();
      root.remove();
    },
  };
}

/** Hold `id` while at least one finger is on `button`. Returns the remover. */
function wireButton(input: InputRuntime, button: HTMLElement, id: string): () => void {
  const fingers = new Set<number>();
  const onDown = (event: Event): void => {
    const pointer = event as unknown as ButtonPointerEventLike;
    pointer.preventDefault();
    input.noteDevice("touch");
    // Released from outside (window blur) while fingers were on it: their pointerups never came.
    if (!input.isButtonDown(id)) fingers.clear();
    fingers.add(pointer.pointerId);
    input.setButton(id, true);
  };
  const onUp = (event: Event): void => {
    const pointer = event as unknown as ButtonPointerEventLike;
    if (!fingers.delete(pointer.pointerId)) return;
    if (fingers.size === 0) input.setButton(id, false);
  };
  const onContextMenu = (event: Event): void => event.preventDefault();
  button.addEventListener("pointerdown", onDown);
  button.addEventListener("pointerup", onUp);
  button.addEventListener("pointercancel", onUp);
  button.addEventListener("pointerleave", onUp);
  button.addEventListener("contextmenu", onContextMenu);
  return () => {
    button.removeEventListener("pointerdown", onDown);
    button.removeEventListener("pointerup", onUp);
    button.removeEventListener("pointercancel", onUp);
    button.removeEventListener("pointerleave", onUp);
    button.removeEventListener("contextmenu", onContextMenu);
    fingers.clear();
    input.setButton(id, false);
  };
}
