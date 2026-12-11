/**
 * Number scrubbing (EDT-30, M22 §9): dragging a number field's label horizontally changes its
 * value. The step is the schema's `step`, else 1 for integers and 0.01 for numbers; Shift
 * multiplies it by 10 and Alt by 0.1; the value clamps to min/max. One scrub is one gesture
 * (`beginGesture`), so one undo step.
 *
 * @module
 */

import type { CommandStack, EditorCommand } from "../commands/command.ts";

/** What a scrub knows about its field. */
export interface ScrubSpec {
  readonly integer: boolean;
  readonly step?: number;
  readonly min?: number;
  readonly max?: number;
}

/** Modifier keys held while scrubbing. */
export interface ScrubModifiers {
  readonly shift: boolean;
  readonly alt: boolean;
}

/** TUNED (M22 §9): px of pointer travel per step. */
export const SCRUB_PX_PER_STEP = 2;

/** The base step of a field. */
export function scrubStep(spec: ScrubSpec): number {
  if (spec.step !== undefined && spec.step > 0) return spec.step;
  return spec.integer ? 1 : 0.01;
}

/** Decimal places of a step (0.01 → 2), so results do not drift (0.1 + 0.2). */
function decimalsOf(step: number): number {
  const text = String(step);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : Math.min(10, text.length - dot - 1);
}

/** The value after scrubbing `deltaPx` from `start`. */
export function scrubValue(
  start: number,
  deltaPx: number,
  spec: ScrubSpec,
  modifiers: ScrubModifiers,
): number {
  const factor = modifiers.shift ? 10 : modifiers.alt ? 0.1 : 1;
  const step = scrubStep(spec) * factor;
  const steps = Math.trunc(deltaPx / SCRUB_PX_PER_STEP);
  let value = start + steps * step;
  value = spec.integer ? Math.round(value) : Number(value.toFixed(decimalsOf(step) + 1));
  if (spec.min !== undefined) value = Math.max(spec.min, value);
  if (spec.max !== undefined) value = Math.min(spec.max, value);
  return value + 0; // no -0
}

/** A running scrub. */
export interface Scrub {
  /** The pointer moved to `deltaPx` from where the scrub started. */
  move(deltaPx: number, modifiers: ScrubModifiers): void;
  /** Ends the gesture (one undo step when anything changed). */
  end(): void;
  /** Undoes everything the scrub wrote. */
  cancel(): void;
}

/**
 * Starts a scrub of a value that was `start`: every move writes `write(value)` inside one
 * gesture labelled `label`; moves that land on the current value write nothing.
 */
export function beginScrub(
  commands: Pick<CommandStack, "beginGesture" | "run">,
  label: string,
  start: number,
  spec: ScrubSpec,
  write: (value: number) => EditorCommand,
): Scrub {
  const gesture = commands.beginGesture(label);
  let current = start;
  return {
    move(deltaPx, modifiers) {
      const next = scrubValue(start, deltaPx, spec, modifiers);
      if (next === current) return;
      current = next;
      commands.run(write(next));
    },
    end: () => gesture.end(),
    cancel: () => gesture.cancel(),
  };
}
