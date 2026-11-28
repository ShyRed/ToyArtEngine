/**
 * Latch-side replay (INP-12, QA-14; M02 contract §9.4): at the start of every `input.latch` the
 * replayer writes the recorded latched view of each recorded Action and Axis, and the recorded
 * `tickDevice`, overriding devices and injections. Replayed Action views are marked `injected`,
 * so when the replay ends the next latch returns to the devices with correct edges (released
 * unless a device still holds the Action).
 *
 * Internal module (not exported from mod.ts). `apply` allocates nothing.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { describeValue } from "../bindings.ts";
import { inputErrors } from "../input_errors.ts";
import type { ActionSlot, AxisSlot } from "../input_slots.ts";
import type { InputDevice } from "../input_state.ts";
import {
  findRecordingProblems,
  type InputRecording,
  RECORDED_HELD,
  RECORDED_PRESSED,
  RECORDED_RELEASED,
} from "./input_recording.ts";

interface ActionTrack {
  readonly slot: ActionSlot;
  readonly entries: readonly (readonly number[])[];
  cursor: number;
  held: boolean;
  value: number;
}

interface AxisTrack {
  readonly slot: AxisSlot;
  readonly entries: readonly (readonly number[])[];
  cursor: number;
  /** The value that holds until the next entry (0 before the first). */
  x: number;
  y: number;
}

/** What `createReplayer` needs from the runtime to check names and the tick rate. */
export interface ReplayTarget {
  readonly actionsByName: ReadonlyMap<string, ActionSlot>;
  readonly axesByName: ReadonlyMap<string, AxisSlot>;
  readonly tickRate: number;
}

/**
 * Validate `recording` (format and this Game: names, Axis dimensions, tick rate) and build its
 * replayer. Every problem in one TAE3006.
 */
export function createReplayer(recording: unknown, target: ReplayTarget): InputReplayer {
  const problems = findRecordingProblems(recording);
  if (problems.length === 0) findGameProblems(recording as InputRecording, target, problems);
  if (problems.length > 0) {
    throw inputErrors.invalidInputRecording({ site: "input.replay()" }, problems);
  }
  return new InputReplayer(recording as InputRecording, target);
}

function findGameProblems(
  recording: InputRecording,
  target: ReplayTarget,
  problems: ValidationProblem[],
): void {
  if (recording.tickRate !== target.tickRate) {
    problems.push({
      path: "tickRate",
      message:
        `The recording was made at ${recording.tickRate} Hz; this Game ticks at ${target.tickRate} Hz.`,
      expected: String(target.tickRate),
      received: describeValue(recording.tickRate),
    });
  }
  for (const name of Object.keys(recording.actions)) {
    if (!target.actionsByName.has(name)) unknownName(problems, "actions", "Action", name);
  }
  for (const [name, entries] of Object.entries(recording.axes)) {
    const slot = target.axesByName.get(name);
    if (slot === undefined) {
      unknownName(problems, "axes", "Axis", name);
      continue;
    }
    const length = slot.dimension === "1d" ? 2 : 3;
    if (entries.length > 0 && entries[0].length !== length) {
      problems.push({
        path: `axes.${name}`,
        message: `"${name}" is a ${slot.dimension} Axis in this Game; the recording stores ${
          entries[0].length === 2 ? "1d" : "2d"
        } values.`,
        expected: slot.dimension,
        received: entries[0].length === 2 ? "1d" : "2d",
      });
    }
  }
}

function unknownName(
  problems: ValidationProblem[],
  key: string,
  kind: string,
  name: string,
): void {
  problems.push({
    path: `${key}.${name}`,
    message:
      `The ${kind} "${name}" is not declared by this Game (replay with the input options it was recorded with).`,
    received: name,
  });
}

/** Plays one recording back, one Tick per `apply()`. */
export class InputReplayer {
  readonly #ticks: number;
  readonly #actions: ActionTrack[];
  readonly #axes: AxisTrack[];
  readonly #devices: InputRecording["devices"];
  #deviceCursor = 0;
  #device: InputDevice = "none";
  #tick = 0;

  constructor(recording: InputRecording, target: ReplayTarget) {
    this.#ticks = recording.ticks;
    this.#actions = Object.entries(recording.actions).map(([name, entries]) => ({
      slot: target.actionsByName.get(name)!,
      entries,
      cursor: 0,
      held: false,
      value: 0,
    }));
    this.#axes = Object.entries(recording.axes).map(([name, entries]) => ({
      slot: target.axesByName.get(name)!,
      entries,
      cursor: 0,
      x: 0,
      y: 0,
    }));
    this.#devices = recording.devices;
  }

  /** True once every recorded Tick was applied. */
  get finished(): boolean {
    return this.#tick >= this.#ticks;
  }

  /**
   * Write the next recorded Tick into the Tick views (call only while not finished). Returns the
   * recorded `tickDevice` of that Tick.
   */
  apply(): InputDevice {
    const tick = this.#tick;
    for (let i = 0; i < this.#actions.length; i++) applyAction(this.#actions[i], tick);
    for (let i = 0; i < this.#axes.length; i++) applyAxis(this.#axes[i], tick);
    const devices = this.#devices;
    if (this.#deviceCursor < devices.length && devices[this.#deviceCursor][0] === tick) {
      this.#device = devices[this.#deviceCursor][1];
      this.#deviceCursor += 1;
    }
    this.#tick += 1;
    return this.#device;
  }
}

function applyAction(track: ActionTrack, tick: number): void {
  const view = track.slot.tick;
  const entry = track.cursor < track.entries.length ? track.entries[track.cursor] : undefined;
  if (entry !== undefined && entry[0] === tick) {
    track.cursor += 1;
    const flags = entry[1];
    track.held = (flags & RECORDED_HELD) !== 0;
    track.value = entry.length === 3 ? entry[2] : (track.held ? 1 : 0);
    view.pressed = (flags & RECORDED_PRESSED) !== 0;
    view.released = (flags & RECORDED_RELEASED) !== 0;
  } else {
    view.pressed = false;
    view.released = false;
  }
  view.held = track.held;
  view.value = track.value;
  view.injected = true;
  // Device transitions during the replay are not edges afterwards.
  view.downsSeen = track.slot.downs;
  view.upsSeen = track.slot.ups;
}

function applyAxis(track: AxisTrack, tick: number): void {
  const entry = track.cursor < track.entries.length ? track.entries[track.cursor] : undefined;
  if (entry !== undefined && entry[0] === tick) {
    track.cursor += 1;
    track.x = entry[1];
    track.y = entry.length === 3 ? entry[2] : 0;
  }
  const view = track.slot.tick;
  view.x = track.x;
  view.y = track.y;
}
