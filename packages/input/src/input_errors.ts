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
      "The format or version is wrong, Ticks are unsorted, flags or values are malformed, a name is unknown to this Game, or the tick rate differs.",
    fix: () =>
      "Re-record it, or regenerate the sandbox recordings with `deno task recordings` (each problem is listed below).",
  }),
  inputRecordingConflict: errorTemplate<{ method: string; state: string }>()({
    code: "TAE3007",
    title: "Input recording conflict",
    level: "error",
    what: (p) => `${p.method} was called while input is ${p.state}.`,
    why: () => "Recording and replay are exclusive, one at a time.",
    fix: () => "Stop the running recording or replay first.",
  }),
  invalidHapticEffect: errorTemplate<{ site: string; value: string }>()({
    code: "TAE3008",
    title: "Invalid haptic effect",
    level: "error",
    what: (p) => `${p.site} got ${p.value}.`,
    why: () =>
      "Presets are thud, tick and buzz; pattern magnitudes must be in 0..1 and durations in 1..5000 ms; intensity must be in 0..1.",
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
} as const;

/** Typed factories for every input error. */
export const inputErrors = defineErrors(inputErrorTemplates);
