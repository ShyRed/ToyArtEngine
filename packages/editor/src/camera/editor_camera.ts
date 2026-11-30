/**
 * The editor camera controller (EDT-15, M08 §8.2): a View Override driven by the mouse and the
 * keyboard. Right drag looks (WASD/QE fly while held, Shift ×3), middle drag pans, the wheel
 * dollies toward the cursor, Alt + left drag orbits the pivot. F frames the Selection; the preset
 * views are Top, Side, Front and Perspective. The override is cleared during a Test Run and
 * restored after it.
 *
 * DOM-free: the viewport input layer forwards events in CSS px.
 *
 * @module
 */

import { type ReadonlySignal, signal } from "@preact/signals";
import type { Perspective, Vec3 } from "@toyart/core";
import type { EditorRenderSeams, MutableRay, ViewOverride } from "../host.ts";
import {
  type CameraPreset,
  dolly,
  FALLBACK_VIEW,
  fly,
  forwardOf,
  frameBounds,
  initialView,
  look,
  orbit,
  pan,
  presetView,
  toggleProjection,
} from "./camera_math.ts";

/** Distance used for pan and dolly when nothing is picked under the cursor. */
const DEFAULT_FOCUS_DISTANCE_M = 10;

/** Fly keys (KeyboardEvent.code) and their direction. */
const FLY_KEYS: Readonly<Record<string, { right?: number; up?: number; forward?: number }>> = {
  KeyW: { forward: 1 },
  KeyS: { forward: -1 },
  KeyA: { right: -1 },
  KeyD: { right: 1 },
  KeyE: { up: 1 },
  KeyQ: { up: -1 },
};

/** The editor camera. */
export interface EditorCamera {
  readonly view: ReadonlySignal<ViewOverride>;
  /** True while a right drag is active (fly keys are camera keys then, not shortcuts). */
  readonly looking: ReadonlySignal<boolean>;
  /** Starts from render's current view (2.5D defaults on the first call) and applies the override. */
  activate(perspective: Perspective): void;
  /** Clears the override (Test Run), keeping the pose for {@link activate}. */
  suspend(): void;
  /** Pointer down in CSS px; true when the camera takes the drag. */
  pointerDown(event: CameraPointer): boolean;
  pointerMove(event: CameraPointer): void;
  pointerUp(): void;
  /** Wheel `steps` (positive = toward) at the cursor. */
  wheel(steps: number, x: number, y: number): void;
  /** Fly keys while looking; true when the key was taken. */
  key(code: string, down: boolean, shiftKey: boolean): boolean;
  /** Advances flying by `seconds`. */
  update(seconds: number): void;
  /** Frames the box (F, "Frame Level"). */
  frame(min: Vec3, max: Vec3): void;
  /** Switches to a preset view centred on `target`. */
  preset(preset: CameraPreset, target?: Vec3): void;
  /** Numpad 5. */
  toggleProjection(): void;
  /** Sets a pose directly (tests, extensions). */
  setView(view: ViewOverride): void;
}

/** A pointer in CSS px from the canvas' top-left. */
export interface CameraPointer {
  readonly x: number;
  readonly y: number;
  readonly button: number;
  readonly altKey: boolean;
  readonly shiftKey?: boolean;
}

/** What the camera needs from the host. */
export interface EditorCameraOptions {
  readonly renderer: EditorRenderSeams;
  /** Canvas height in CSS px (pan and orthographic scale). */
  readonly viewportHeight: () => number;
  /** The orbit pivot: the Selection's centre, else null (then the picked point). */
  readonly pivot: () => Vec3 | null;
}

/** Creates the controller (no override is set until {@link EditorCamera.activate}). */
export function createEditorCamera(options: EditorCameraOptions): EditorCamera {
  const view = signal<ViewOverride>(FALLBACK_VIEW);
  const looking = signal(false);
  let started = false;
  let active = false;
  let drag: {
    mode: "look" | "pan" | "orbit";
    x: number;
    y: number;
    pivot: Vec3 | null;
    distance: number;
  } | null = null;
  const held = new Set<string>();
  let fast = false;

  const apply = (next: ViewOverride) => {
    view.value = next;
    if (active) options.renderer.setViewOverride?.(next);
  };
  const ray: MutableRay = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
  const pointDistance = (x: number, y: number) => {
    const hit = options.renderer.pick?.(x, y);
    return hit === null || hit === undefined ? DEFAULT_FOCUS_DISTANCE_M : hit.distance;
  };

  return {
    view,
    looking,
    activate(perspective) {
      if (!started) {
        started = true;
        const game = options.renderer.currentView?.() ?? null;
        view.value = initialView(game ?? FALLBACK_VIEW, perspective);
      }
      active = true;
      options.renderer.setViewOverride?.(view.value);
    },
    suspend() {
      active = false;
      drag = null;
      looking.value = false;
      held.clear();
      options.renderer.setViewOverride?.(null);
    },
    pointerDown(event) {
      if (!active) return false;
      let mode: "look" | "pan" | "orbit" | null = null;
      if (event.button === 2) mode = "look";
      else if (event.button === 1) mode = "pan";
      else if (event.button === 0 && event.altKey) mode = "orbit";
      if (mode === null) return false;
      let pivot: Vec3 | null = null;
      if (mode === "orbit") {
        pivot = options.pivot() ?? options.renderer.pick?.(event.x, event.y)?.point ?? null;
        if (pivot === null) {
          const f = forwardOf(view.value);
          const p = view.value.position;
          const d = DEFAULT_FOCUS_DISTANCE_M;
          pivot = { x: p.x + f.x * d, y: p.y + f.y * d, z: p.z + f.z * d };
        }
      }
      drag = { mode, x: event.x, y: event.y, pivot, distance: pointDistance(event.x, event.y) };
      looking.value = mode === "look";
      return true;
    },
    pointerMove(event) {
      if (drag === null) return;
      const dx = event.x - drag.x;
      const dy = event.y - drag.y;
      drag.x = event.x;
      drag.y = event.y;
      if (drag.mode === "look") apply(look(view.value, dx, dy));
      else if (drag.mode === "pan") {
        apply(pan(view.value, dx, dy, options.viewportHeight(), drag.distance));
      } else apply(orbit(view.value, drag.pivot!, dx, dy));
    },
    pointerUp() {
      drag = null;
      looking.value = false;
      held.clear();
    },
    wheel(steps, x, y) {
      if (!active) return;
      const direction = options.renderer.screenRay?.(x, y, ray) === true
        ? { ...ray.direction }
        : forwardOf(view.value);
      apply(dolly(view.value, steps, direction, pointDistance(x, y)));
    },
    key(code, down, shiftKey) {
      fast = shiftKey;
      if (!looking.value || !Object.hasOwn(FLY_KEYS, code)) return false;
      if (down) held.add(code);
      else held.delete(code);
      return true;
    },
    update(seconds) {
      if (!active || held.size === 0) return;
      const input = { right: 0, up: 0, forward: 0 };
      for (const code of held) {
        const key = FLY_KEYS[code];
        input.right += key.right ?? 0;
        input.up += key.up ?? 0;
        input.forward += key.forward ?? 0;
      }
      apply(fly(view.value, input, seconds, fast));
    },
    frame(min, max) {
      apply(frameBounds(view.value, min, max));
    },
    preset(preset, target) {
      const current = view.value;
      const f = forwardOf(current);
      const centre = target ?? {
        x: current.position.x + f.x * DEFAULT_FOCUS_DISTANCE_M,
        y: current.position.y + f.y * DEFAULT_FOCUS_DISTANCE_M,
        z: current.position.z + f.z * DEFAULT_FOCUS_DISTANCE_M,
      };
      const height = current.projection === "orthographic"
        ? current.orthoHeight
        : 2 * DEFAULT_FOCUS_DISTANCE_M * Math.tan((current.fovDeg * Math.PI) / 360);
      apply(presetView(current, preset, centre, height));
    },
    toggleProjection() {
      apply(toggleProjection(view.value, DEFAULT_FOCUS_DISTANCE_M));
    },
    setView(next) {
      apply(next);
    },
  };
}
