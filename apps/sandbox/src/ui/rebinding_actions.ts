/**
 * The logic behind the sandbox Controls Screen (M05 contract §16.6, INP-07, A11Y-01), kept free of
 * Preact and the DOM so headless tests cover it: which targets get rows, capturing and applying a
 * rebind (refused on conflict, swapped on request), the key of one part of the `move` composite,
 * the gamepad choice for `move`, and the texts of cells and conflicts.
 *
 * @module
 */

import {
  type Binding,
  type BindingConflict,
  type BindingTarget,
  type Input,
  isToyArtError,
  type KeyCode,
  type UiRuntime,
} from "@toyart/engine";

/** Actions with one keyboard and one gamepad cell each (rows of focus group 1). */
export const REBIND_ACTIONS = ["jump", "interact", "dash", "pause"] as const;
/** The four keys of the `move` keyboard composite, each its own cell. */
export const MOVE_PARTS = ["up", "down", "left", "right"] as const;
/** One part of the `move` composite. */
export type MovePart = (typeof MOVE_PARTS)[number];
/** Device kinds a cell rebinds (touch rebinding is M18). */
export type RebindDevice = "keyboardMouse" | "gamepad";
/** The gamepad Bindings the `move` gamepad Choice Stepper offers. */
export type MoveGamepadChoice = "Gamepad.LeftStick" | "Gamepad.DPad";

/** What one cell rebinds: a target on a device kind, or one key of the `move` composite. */
export interface RebindRequest {
  readonly target: BindingTarget;
  readonly device: RebindDevice;
  readonly part?: MovePart;
}

/** How a capture-and-rebind ended. */
export type RebindOutcome =
  | { readonly kind: "cancelled" }
  | { readonly kind: "applied" }
  | {
    readonly kind: "conflict";
    readonly binding: Binding;
    readonly conflicts: readonly BindingConflict[];
  };

/** The keys of the two named composites (`WASD`, `Arrows`). */
const NAMED_COMPOSITES: Readonly<Record<"WASD" | "Arrows", Readonly<Record<MovePart, KeyCode>>>> = {
  WASD: { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD" },
  Arrows: { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" },
};

/** The key of `part` in the first keyboard composite of `bindings` (what a part rebind replaces). */
export function partKey(bindings: readonly Binding[], part: MovePart): KeyCode | null {
  for (const binding of bindings) {
    if (binding === "WASD" || binding === "Arrows") return NAMED_COMPOSITES[binding][part];
    if (typeof binding === "object" && binding.composite === "2d") return binding[part];
  }
  return null;
}

/**
 * Applies `binding` to the request's target. With the default "refuse" a conflict changes
 * nothing and is returned; "swap" resolves it. A Binding the target cannot take (TAE3016, for
 * example a mouse button for a composite part) counts as cancelled; every other error is thrown.
 */
export function applyRebind(
  input: Input,
  request: RebindRequest,
  binding: Binding,
  onConflict: "refuse" | "swap" = "refuse",
): RebindOutcome {
  let result;
  try {
    result = input.bindings.rebind(
      request.target,
      binding,
      request.part === undefined ? { onConflict } : { part: request.part, onConflict },
    );
  } catch (error) {
    if (isToyArtError(error) && error.code === "TAE3016") return { kind: "cancelled" };
    throw error;
  }
  return result.applied
    ? { kind: "applied" }
    : { kind: "conflict", binding, conflicts: result.conflicts };
}

/**
 * Waits for the next control of the request's device kind, then applies it. A whole-Binding
 * keyboard cell also accepts a mouse button pressed on `cell`; a composite part takes keys only.
 */
export async function captureRebind(
  input: Input,
  request: RebindRequest,
  cell?: EventTarget,
): Promise<RebindOutcome> {
  const pointerTarget = request.part === undefined && request.device === "keyboardMouse"
    ? cell
    : undefined;
  const binding = await input.captureNext({
    devices: [request.device],
    ...(pointerTarget === undefined ? {} : { pointerTarget }),
  });
  return binding === null ? { kind: "cancelled" } : applyRebind(input, request, binding);
}

/** The control a cell shows now (null when the target has none on that device kind). */
export function cellControl(input: Input, request: RebindRequest): Binding | null {
  return request.part === undefined
    ? input.bindings.glyphControl(request.target, request.device)
    : partKey(input.bindings.of(request.target), request.part);
}

/** The current `move` gamepad choice (the first gamepad Binding; a stick unless it is the D-pad). */
export function moveGamepadChoice(input: Input): MoveGamepadChoice {
  return input.bindings.glyphControl("move", "gamepad") === "Gamepad.DPad"
    ? "Gamepad.DPad"
    : "Gamepad.LeftStick";
}

/** Replaces the `move` gamepad Binding with the chosen stick or D-pad. */
export function setMoveGamepad(input: Input, choice: MoveGamepadChoice): void {
  input.bindings.rebind("move", choice);
}

/** The visible name of a target: `engine.action.<target>`, else the target itself. */
export function targetName(ui: UiRuntime, target: string): string {
  const key = `engine.action.${target}`;
  return ui.localization.has(key) ? ui.localization.t(key) : target;
}

/** The String Table key of a `move` part's name. */
export function movePartKey(part: MovePart): string {
  return `rebind.move${part[0].toUpperCase()}${part.slice(1)}`;
}

/** The accessible name of a cell: "<Action>, keyboard: <control>". */
export function cellLabel(ui: UiRuntime, input: Input, request: RebindRequest): string {
  const control = cellControl(input, request);
  const name = request.part === undefined
    ? targetName(ui, request.target)
    : ui.localization.t(movePartKey(request.part));
  return ui.localization.t("rebind.cell", {
    action: name,
    device: ui.localization.t(`rebind.device.${request.device}`),
    control: control === null
      ? ui.localization.t("engine.glyph.unbound")
      : ui.glyphs.label(control),
  });
}

/** "<control> is already used by <action>." for the first conflict. */
export function conflictText(ui: UiRuntime, conflict: BindingConflict): string {
  const owner = conflict.target ?? conflict.reservedBy ?? conflict.context;
  return ui.localization.t("engine.rebind.conflict", {
    control: ui.glyphs.label(conflict.control),
    action: targetName(ui, owner),
  });
}
