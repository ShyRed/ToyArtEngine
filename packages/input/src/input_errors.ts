/**
 * The input error catalog (TAE3xxx). Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const inputErrorTemplates = {
  unknownInputName: errorTemplate<
    { kind: "Action" | "Axis"; name: string; candidates: readonly string[] }
  >()({
    code: "TAE3001",
    title: "Unknown input name",
    level: "error",
    what: (p) => `${p.kind} "${p.name}".`,
    why: (p) =>
      `No ${p.kind} with this name has Bindings in this Game's input options.${hint(p.candidates)}`,
    fix: (p) =>
      `Add the name to the type map (declare module "@toyart/engine" { interface ${
        p.kind === "Action" ? "InputActions" : "InputAxes"
      } { ... } }) and give it Bindings in createGame({ input }).`,
  }),
  unknownBinding: errorTemplate<{ binding: string; candidates: readonly string[] }>()({
    code: "TAE3002",
    title: "Unknown Binding",
    level: "error",
    what: (p) => `Binding ${p.binding}.`,
    why: (p) =>
      `It is not a KeyboardEvent.code key, a device control ("Gamepad.South", "Mouse.Wheel", "Touch.Stick", ...) or a composite.${
        hint(p.candidates)
      }`,
    fix: () =>
      'Use a value of the Binding type, for example "KeyW", "WASD" or "Gamepad.LeftStick".',
  }),
  bindingDimensionMismatch: errorTemplate<
    { name: string; binding: string; expected: string; actual: string }
  >()({
    code: "TAE3003",
    title: "Binding dimension mismatch",
    level: "error",
    what: (p) => `Binding ${p.binding} (${p.actual}) on "${p.name}", which needs ${p.expected}.`,
    why: () =>
      "Actions take button Bindings, 2D Axes take 2d Bindings and 1D Axes take 1d Bindings.",
    fix: () =>
      'Use a matching Binding, for example "WASD" for a 2D Axis or { composite: "1d", negative, positive } for a 1D Axis.',
  }),
  invalidAxisValue: errorTemplate<{ axis: string; dimension: "1d" | "2d"; value: string }>()({
    code: "TAE3004",
    title: "Invalid Axis value",
    level: "error",
    what: (p) => `setAxis("${p.axis}", ${p.value}).`,
    why: (p) =>
      p.dimension === "2d"
        ? `"${p.axis}" is a 2D Axis: its value is { x, y } with finite numbers.`
        : `"${p.axis}" is a 1D Axis: its value is a finite number.`,
    fix: () =>
      'Pass { x, y } for 2D Axes (setAxis("move", { x: 1, y: 0 })) and a number for 1D Axes (setAxis("zoom", -1)).',
  }),
  invalidInputOption: errorTemplate<{ option: string; value: string; expected: string }>()({
    code: "TAE3005",
    title: "Invalid input option",
    level: "error",
    what: (p) => `${p.option} is ${p.value}.`,
    why: (p) => `It must be ${p.expected}.`,
    fix: (p) => `Pass ${p.expected}, or leave the option out to use its default.`,
  }),
  invalidInputRecording: errorTemplate<{ site: string }>()({
    code: "TAE3006",
    title: "Invalid input recording",
    level: "error",
    what: (p) => `${p.site} got an Input Recording it cannot use.`,
    why: () =>
      "The format or version is wrong, Ticks are unsorted, flags or values are malformed, a Local Player stream has a bad slot or Tick bounds, a name is unknown to this Game, or the tick rate differs.",
    fix: () =>
      "Re-record it, or regenerate the sandbox recordings with `deno task recordings` (each problem is listed below).",
  }),
  inputRecordingConflict: errorTemplate<{ method: string; state: string }>()({
    code: "TAE3007",
    title: "Input recording conflict",
    level: "error",
    what: (p) => `${p.method} was called while input is ${p.state}.`,
    why: () =>
      "Recording and replay are exclusive, one at a time, and a replay's Local Player streams need the Local Player driver and free slots.",
    fix: () => "Stop the running recording or replay first.",
  }),
  invalidHapticEffect: errorTemplate<{ site: string; value: string }>()({
    code: "TAE3008",
    title: "Invalid haptic effect",
    level: "error",
    what: (p) => `${p.site} got ${p.value}.`,
    why: () =>
      "Presets are thud, tick and buzz; pattern magnitudes must be in 0..1 and durations in 1..5000 ms; intensity must be in 0..1; a slot must be 0, 1, 2 or 3.",
    fix: () => "Use thud, tick or buzz or a valid HapticPattern, and keep intensity in 0..1.",
  }),
  inputConsumeOutsideTick: errorTemplate<{ action: string; phase: string }>()({
    code: "TAE3009",
    title: "Input consume outside Tick",
    level: "error",
    what: (p) => `input.consume("${p.action}") was called ${p.phase}.`,
    why: () => "Consuming changes Tick-latched state; doing it per Frame would break replay.",
    fix: () => "Call consume from a preTick, tick or postTick System.",
  }),
  unknownBindingContext: errorTemplate<{ name: string; candidates: readonly string[] }>()({
    code: "TAE3010",
    title: "Unknown Binding Context",
    level: "error",
    what: (p) => `input.contexts.push("${p.name}").`,
    why: (p) =>
      `No pushable Binding Context has this name ("gameplay" is always the bottom of the stack and cannot be pushed).${
        hint(p.candidates)
      }`,
    fix: () =>
      "Define the context in createGame({ input: { contexts } }) or push one of its names.",
  }),
  invalidBindingContexts: errorTemplate<{ count: number }>()({
    code: "TAE3011",
    title: "Invalid Binding Contexts",
    level: "error",
    what: (p) => `The Binding Context definitions have ${p.count} problem(s).`,
    why: () =>
      'Every Action and Axis belongs to exactly one context; names must be camelCase and known, "gameplay" may only set doc, "editor" is reserved and "over" must name a context.',
    fix: () => "Give each Action and Axis one context and fix every problem listed below.",
  }),
  invalidBindingString: errorTemplate<{ text: string; candidates: readonly string[] }>()({
    code: "TAE3012",
    title: "Invalid Binding string",
    level: "error",
    what: (p) => `"${p.text}" is not a Binding string.`,
    why: (p) =>
      `Binding strings are control ids, "2d:up/down/left/right" or "1d:negative/positive" with KeyCode keys.${
        hint(p.candidates)
      }`,
    fix: () =>
      'Use formatBinding output, for example "KeyK", "2d:KeyI/KeyK/KeyJ/KeyL" or "1d:Minus/Equal".',
  }),
  captureInProgress: errorTemplate<Record<string, never>>()({
    code: "TAE3013",
    title: "Capture in progress",
    level: "error",
    what: () => "input.captureNext() was called while another capture is pending.",
    why: () => "Only one control capture can wait for the Player at a time.",
    fix: () => "Await the first capture or abort it (its signal) before starting another.",
  }),
  unknownBindingPreset: errorTemplate<{ name: string; names: readonly string[] }>()({
    code: "TAE3014",
    title: "Unknown Binding Preset",
    level: "error",
    what: (p) => `input.bindings.applyPreset("${p.name}").`,
    why: (p) => `No Binding Preset has this name. Presets: ${p.names.join(", ")}.`,
    fix: () =>
      "Apply one of the listed presets or define it in createGame({ input: { presets } }).",
  }),
  staleBindingOverride: errorTemplate<{ target: string }>()({
    code: "TAE3015",
    title: "Stale Binding override",
    level: "warn",
    what: (p) => `Stored Bindings name the target "${p.target}", which this Game does not have.`,
    why: () =>
      "The override was saved by an older version of the Game (or edited by hand); it is skipped.",
    fix: () => "Reset the Bindings (input.bindings.reset()) or let the next settings save drop it.",
  }),
  invalidRebind: errorTemplate<{ target: string; reason: string }>()({
    code: "TAE3016",
    title: "Invalid rebind",
    level: "error",
    what: (p) => `Rebinding "${p.target}" was refused: ${p.reason}.`,
    why: () =>
      "A part needs a keyboard composite, the Binding must match the target's dimension, and menuConfirm, menuBack, menuUp and menuDown keep a Binding on every device kind that had one (the menu safeguard).",
    fix: () =>
      "Pass a part, a Binding of the right dimension, or keep one menu Binding per device kind.",
  }),
  inputChangeInsideTick: errorTemplate<{ operation: string; phase: string }>()({
    code: "TAE3017",
    title: "Input change inside Tick",
    level: "error",
    what: (p) => `${p.operation} ran in phase ${p.phase}.`,
    why: () =>
      "Binding Context and Binding changes recompile routing; a mid-Tick switch would make Tick reads depend on System order.",
    fix: () => "Do it from a frame-phase System, a DOM handler or outside phases.",
  }),
  bindingConflictDetected: errorTemplate<{ control: string; targets: readonly string[] }>()({
    code: "TAE3018",
    title: "Binding conflict detected",
    level: "warn",
    what: (p) => `${p.control}: ${p.targets.join(" and ")}.`,
    why: () => "Two targets in one conflict scope share a control after loading stored overrides.",
    fix: () =>
      "List input.bindings.allConflicts() in a settings UI and let the Player resolve them.",
  }),
  localPlayerChangeInsideTick: errorTemplate<{ operation: string; phase: string }>()({
    code: "TAE3019",
    title: "Local Player change in a Tick",
    level: "error",
    what: (p) => `${p.operation} ran in phase ${p.phase}.`,
    why: () =>
      "Joins, leaves and the joining switch change which Inputs exist; a mid-Tick change would make Tick reads depend on System order.",
    fix: () => "Do it from a frame-phase System, a DOM handler or outside phases.",
  }),
  localPlayerJoinRefused: errorTemplate<{ operation: string; reason: string }>()({
    code: "TAE3020",
    title: "Local Player join refused",
    level: "error",
    what: (p) => `${p.operation} was refused: ${p.reason}.`,
    why: () =>
      "Local co-op is off, every slot is taken, the slot or device already belongs to a Player, slot 0 cannot leave, or touch was asked for a slot other than 0.",
    fix: () =>
      "Set createGame({ localPlayers: { max } }) above 1, pick a free slot and an unowned device, and keep slot 0 joined.",
  }),
} as const;

/** Typed factories for every input error. */
export const inputErrors = defineErrors(inputErrorTemplates);
