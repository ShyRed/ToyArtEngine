/**
 * The touch runtime (INP-10, INP-15, INP-16; M18 contract §12.3, ADR 0120): mounts the resolved
 * Touch Layout in the Overlay's `touch` layer, feeds the touch Bindings and re-lays the controls
 * when the Perspective or the Player's overrides change.
 *
 * - Buttons are real `<button>`s that hold their binding while any finger is on them (a finger
 *   that starts on a button never feeds the stick); a press calls `onButtonPress` (haptics).
 * - Fixed sticks read their own element; floating sticks and the zones read the canvas
 *   (`touch_zones.ts`).
 * - A button whose binding no Action of the active Binding Contexts uses is hidden
 *   (`data-toy-unbound`); checked every Frame in `input.poll`, written only on change.
 * - `Touch.Tap` and `Touch.Swipe*` are held through one Frame poll and released at the next.
 * - Editing mode (the touch layout Screen): controls take every pointer and are dragged; nothing
 *   is fed; a drag end reports the new centre (before mirroring) through `onEdit`.
 *
 * Internal module of the lazy `@toyart/input/touch` entry.
 *
 * @module
 */

import type { Perspective, PerspectiveState } from "@toyart/core";
import type { DeviceTargets } from "../devices/device_targets.ts";
import { applyRadialDeadzone } from "../devices/radial_deadzone.ts";
import type { InputRuntime } from "../input_runtime.ts";
import {
  type ResolvedTouchControl,
  type ResolvedTouchLayout,
  resolveTouchLayout,
  unmirrorX,
} from "./resolve_touch_layout.ts";
import type { TouchLayoutDefinition, TouchLayoutSettings } from "./touch_layout.ts";
import { mountTouchView, type TouchView } from "./touch_view.ts";
import { attachTouchZones, type TouchPulse, type TouchZones } from "./touch_zones.ts";

/** The attached touch runtime (`attachTouchRuntime`). */
export interface TouchRuntime {
  /** After the Project layout, the Player's overrides and mirroring. */
  readonly layout: ResolvedTouchLayout;
  setPerspective(perspective: Perspective): void;
  setOverrides(settings: TouchLayoutSettings): void;
  /** Customisation mode: controls are draggable, inputs are not fed. */
  setEditing(on: boolean): void;
  detach(): void;
}

/** Options of {@link attachTouchRuntime}. */
export interface TouchRuntimeOptions {
  readonly perspective: Perspective;
  readonly layouts: Readonly<Record<Perspective, TouchLayoutDefinition>>;
  readonly settings: TouchLayoutSettings;
  /** Longest Look Zone touch that is a tap (seconds). */
  readonly tapSeconds: number;
  /** A tap in a Look Zone, in CSS px from the canvas' top-left. */
  readonly onTap: (x: number, y: number) => void;
  /** The canvas: floating sticks and zones read its touch pointers. */
  readonly pointer: DeviceTargets["pointer"];
  /** When given, the layout follows this `perspective` Resource (checked every Frame). */
  readonly follow?: PerspectiveState;
  /** A button went down (haptics). */
  readonly onButtonPress?: () => void;
  /** The `aria-label` of a button (default: its binding's Action name). */
  readonly actionLabel?: (action: string) => string;
  /** Editing mode: a control was picked up. */
  readonly onSelect?: (controlId: string) => void;
  /** Editing mode: a drag ended; the centre in override space (before mirroring), 0..1. */
  readonly onEdit?: (controlId: string, x: number, y: number) => void;
}

const PULSES: readonly TouchPulse[] = [
  "Touch.Tap",
  "Touch.SwipeUp",
  "Touch.SwipeDown",
  "Touch.SwipeLeft",
  "Touch.SwipeRight",
];

/** The part of a PointerEvent a control reads. */
interface ControlPointerEvent {
  readonly pointerType?: string;
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
  preventDefault(): void;
}

/**
 * Mounts the Touch Layout of `options.perspective` in `overlayLayer` (the Overlay's `touch`
 * layer) and starts feeding `input`. Sets the default device to "touch".
 */
export function attachTouchRuntime(
  input: InputRuntime,
  overlayLayer: HTMLElement,
  options: TouchRuntimeOptions,
): TouchRuntime {
  let perspective = options.perspective;
  let settings = options.settings;
  let editing = false;
  let followedVersion = options.follow?.version ?? 0;
  /** Polls left before each pulse is released (0 = up). */
  const pulseFrames = new Uint8Array(PULSES.length);
  const pulse = (binding: TouchPulse): void => {
    input.noteDevice("touch");
    input.setButton(binding, true);
    pulseFrames[PULSES.indexOf(binding)] = 2;
  };
  let mounted = mount();
  input.setDefaultDevice("touch");

  const removePoller = input.addPoller(() => {
    for (let i = 0; i < PULSES.length; i++) {
      if (pulseFrames[i] === 0) continue;
      pulseFrames[i] -= 1;
      if (pulseFrames[i] === 0) input.setButton(PULSES[i], false);
    }
    const follow = options.follow;
    if (follow !== undefined && follow.version !== followedVersion) {
      followedVersion = follow.version;
      if (follow.current !== perspective) runtime.setPerspective(follow.current);
    }
    mounted.refreshUnbound();
  });

  function mount() {
    const layout = resolveTouchLayout(perspective, options.layouts, settings);
    const view = mountTouchView(
      overlayLayer,
      layout,
      (control) => labelOf(input, control, options),
    );
    const zones: TouchZones = attachTouchZones(
      input,
      options.pointer,
      layout.controls,
      { deadzone: input.options.deadzone, tapSeconds: options.tapSeconds, remPx: view.remPx },
      {
        stick(index, active, originX, originY, x, y) {
          view.setStick(index, active ? { x: originX, y: originY } : null, x, y);
        },
        pulse,
        tap: (x, y) => options.onTap(x, y),
      },
    );
    const disposers = view.controls.map((entry, index) =>
      wireControl(input, view, index, entry.control, () => editing, options)
    );
    /** The routed state written last per control (2 = never written). */
    const unbound = new Uint8Array(layout.controls.length).fill(2);
    const refreshUnbound = (): void => {
      for (let i = 0; i < layout.controls.length; i++) {
        const binding = layout.controls[i].binding;
        if (binding === null) continue;
        const hidden = input.isRouted(binding) ? 0 : 1;
        if (unbound[i] === hidden) continue;
        unbound[i] = hidden;
        view.setUnbound(i, hidden === 1);
      }
    };
    refreshUnbound();
    view.setEditing(editing);
    zones.setFeeding(!editing);
    return {
      layout,
      view,
      refreshUnbound,
      unmount() {
        zones.detach();
        for (const dispose of disposers) dispose();
        view.remove();
      },
    };
  }

  const relayout = (): void => {
    mounted.unmount();
    mounted = mount();
  };

  let attached = true;
  const runtime: TouchRuntime = {
    get layout() {
      return mounted.layout;
    },
    setPerspective(next) {
      if (!attached || next === perspective) return;
      perspective = next;
      relayout();
    },
    setOverrides(next) {
      if (!attached) return;
      settings = next;
      relayout();
    },
    setEditing(on) {
      if (!attached || on === editing) return;
      editing = on;
      relayout();
    },
    detach() {
      if (!attached) return;
      attached = false;
      removePoller();
      mounted.unmount();
      for (let i = 0; i < PULSES.length; i++) {
        if (pulseFrames[i] !== 0) input.setButton(PULSES[i], false);
        pulseFrames[i] = 0;
      }
    },
  };
  return runtime;
}

/** The `aria-label` of a control: its bound Action's label, or the control id. */
function labelOf(
  input: InputRuntime,
  control: ResolvedTouchControl,
  options: TouchRuntimeOptions,
): string {
  const binding = control.binding;
  if (binding === null) return control.id;
  const action = input.options.actions.find((entry) => entry.bindings.includes(binding));
  if (action === undefined) return control.id;
  return options.actionLabel?.(action.name) ?? action.name;
}

/** Button holding, fixed stick reading and editing drags of one control. Returns the remover. */
function wireControl(
  input: InputRuntime,
  view: TouchView,
  index: number,
  control: ResolvedTouchControl,
  editing: () => boolean,
  options: TouchRuntimeOptions,
): () => void {
  const element = view.controls[index].element;
  const fingers = new Set<number>();
  const binding = control.binding;
  const stickValue = { x: 0, y: 0 };
  let dragId = -1;
  let layerLeft = 0;
  let layerTop = 0;
  let layerWidth = 1;
  let layerHeight = 1;
  let stickX = 0;
  let stickY = 0;

  const onDown = (event: Event): void => {
    const pointer = event as unknown as ControlPointerEvent;
    pointer.preventDefault();
    if (editing()) {
      const rect = view.root.getBoundingClientRect();
      layerLeft = rect.left;
      layerTop = rect.top;
      layerWidth = rect.width > 0 ? rect.width : 1;
      layerHeight = rect.height > 0 ? rect.height : 1;
      dragId = pointer.pointerId;
      options.onSelect?.(control.id);
      return;
    }
    input.noteDevice("touch");
    if (control.kind === "stick") {
      const rect = element.getBoundingClientRect();
      stickX = rect.left + rect.width / 2;
      stickY = rect.top + rect.height / 2;
      fingers.add(pointer.pointerId);
      moveStick(pointer);
      return;
    }
    if (binding === null) return;
    // Released from outside (window blur) while fingers were on it: their pointerups never came.
    if (!input.isButtonDown(binding)) fingers.clear();
    fingers.add(pointer.pointerId);
    input.setButton(binding, true);
    element.setAttribute("data-toy-active", "true"); // the press style (ui's touch_css.ts)
    options.onButtonPress?.();
  };
  const moveStick = (pointer: ControlPointerEvent): void => {
    const radius = control.sizeRem * view.remPx / 2;
    const x = (pointer.clientX - stickX) / radius;
    const y = control.stick?.axes === "horizontal" ? 0 : -(pointer.clientY - stickY) / radius;
    applyRadialDeadzone(x, y, input.options.deadzone, stickValue);
    input.setVector("Touch.Stick", stickValue.x, stickValue.y);
    view.setStick(index, null, stickValue.x, stickValue.y);
  };
  const onMove = (event: Event): void => {
    const pointer = event as unknown as ControlPointerEvent;
    if (pointer.pointerId === dragId) {
      view.moveTo(index, pointer.clientX - layerLeft, pointer.clientY - layerTop);
    } else if (control.kind === "stick" && fingers.has(pointer.pointerId)) moveStick(pointer);
  };
  const onUp = (event: Event): void => {
    const pointer = event as unknown as ControlPointerEvent;
    if (pointer.pointerId === dragId) {
      dragId = -1;
      const x = clampUnit((pointer.clientX - layerLeft) / layerWidth);
      const y = clampUnit((pointer.clientY - layerTop) / layerHeight);
      options.onEdit?.(control.id, unmirrorX(x, controlMirrored(view)), y);
      return;
    }
    if (!fingers.delete(pointer.pointerId) || fingers.size > 0) return;
    if (control.kind === "stick") {
      input.setVector("Touch.Stick", 0, 0);
      view.setStick(index, null, 0, 0);
    } else if (binding !== null) {
      input.setButton(binding, false);
      element.setAttribute("data-toy-active", "false");
    }
  };
  const onContextMenu = (event: Event): void => event.preventDefault();
  element.addEventListener("pointerdown", onDown);
  element.addEventListener("pointermove", onMove);
  element.addEventListener("pointerup", onUp);
  element.addEventListener("pointercancel", onUp);
  if (control.kind === "button") element.addEventListener("pointerleave", onUp);
  element.addEventListener("contextmenu", onContextMenu);
  return () => {
    element.removeEventListener("pointerdown", onDown);
    element.removeEventListener("pointermove", onMove);
    element.removeEventListener("pointerup", onUp);
    element.removeEventListener("pointercancel", onUp);
    element.removeEventListener("pointerleave", onUp);
    element.removeEventListener("contextmenu", onContextMenu);
    const held = fingers.size > 0;
    fingers.clear();
    if (binding !== null && held) input.setButton(binding, false);
    if (control.kind === "button") element.setAttribute("data-toy-active", "false");
    if (control.kind === "stick" && held) input.setVector("Touch.Stick", 0, 0);
  };
}

function controlMirrored(view: TouchView): boolean {
  return view.root.getAttribute("data-toy-mirrored") === "true";
}

function clampUnit(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}
