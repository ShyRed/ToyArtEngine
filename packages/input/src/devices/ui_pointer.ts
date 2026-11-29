/**
 * Active Device from pointer use on the Overlay (INP-09, M05 §8.7): menus put a backdrop above the
 * canvas, so the mouse and touch adapters (which listen on the canvas) never see a click or tap in
 * a Screen. This adapter listens on the Overlay root and applies the same rules: a mouse or pen
 * pointer down switches to "keyboardMouse" at once, a touch pointer down to "touch", and mouse
 * motion only after {@link MOUSE_DEVICE_SWITCH_PX} px accumulated within one Frame. It drives no
 * control (Overlay pointer events belong to the UI). A pointer down an engine control already
 * handled (the on-screen touch controls preventDefault theirs and note "touch") is skipped.
 *
 * @module
 */

import type { InputRuntime } from "../input_runtime.ts";
import type { EventTargetLike } from "./device_targets.ts";
import { MOUSE_DEVICE_SWITCH_PX } from "./mouse.ts";

/** The part of a PointerEvent this adapter reads. */
interface UiPointerEventLike {
  readonly pointerType?: string;
  readonly defaultPrevented?: boolean;
  readonly movementX?: number;
  readonly movementY?: number;
}

/** Listen for pointer use on `target` (the Overlay root). Returns the detach function. */
export function attachUiPointer(input: InputRuntime, target: EventTargetLike): () => void {
  // Motion accumulated since the last input.poll [x, y]; a typed array, so no boxing per event.
  const motion = new Float64Array(2);
  const removePoller = input.addPoller(() => {
    motion[0] = 0;
    motion[1] = 0;
  });
  const onPointerDown = (event: Event): void => {
    const pointer = event as unknown as UiPointerEventLike;
    if (pointer.defaultPrevented === true) return;
    input.noteDevice(pointer.pointerType === "touch" ? "touch" : "keyboardMouse");
  };
  const onPointerMove = (event: Event): void => {
    const pointer = event as unknown as UiPointerEventLike;
    if (pointer.pointerType === "touch") return;
    motion[0] += pointer.movementX ?? 0;
    motion[1] += pointer.movementY ?? 0;
    const limit = MOUSE_DEVICE_SWITCH_PX * MOUSE_DEVICE_SWITCH_PX;
    if (motion[0] * motion[0] + motion[1] * motion[1] >= limit) input.noteDevice("keyboardMouse");
  };
  target.addEventListener("pointerdown", onPointerDown);
  target.addEventListener("pointermove", onPointerMove);
  return () => {
    removePoller();
    target.removeEventListener("pointerdown", onPointerDown);
    target.removeEventListener("pointermove", onPointerMove);
  };
}
