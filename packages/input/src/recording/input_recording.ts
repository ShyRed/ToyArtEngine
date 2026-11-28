/**
 * Input Recording format v1 (INP-12, QA-14; M02 contract §9.4, ADR 0031): a sparse JSON record of
 * the latched per-Tick input, including the Tick-latched device, so a replay reproduces the
 * recorded Ticks bit-exactly.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { describeValue } from "../bindings.ts";
import { inputErrors } from "../input_errors.ts";
import type { InputDevice } from "../input_state.ts";

/** The `format` value of every Input Recording. */
export const INPUT_RECORDING_FORMAT = "toyart-input-recording" as const;

/** Sparse record of latched input per Tick. JSON as stored under apps/sandbox/recordings/. */
export interface InputRecording {
  readonly format: "toyart-input-recording";
  readonly version: 1;
  readonly tickRate: number;
  /** Number of Ticks recorded. */
  readonly ticks: number;
  /**
   * Context for replay harnesses. `level` is checked by replayRecording (TAE9008), `startTick` too
   * (TAE9009).
   */
  readonly meta: {
    readonly level?: string;
    readonly seed?: number;
    readonly perspective?: string;
    readonly note?: string;
    /**
     * Game Tick of the first recorded Tick, written by the recorder only when it is not 0 (absent
     * means 0). Press stamps, timers and platform phases count absolute Ticks, so only a recording
     * that starts at Tick 0 of a fresh Game replays through replayRecording.
     */
    readonly startTick?: number;
  };
  /**
   * Per Action: entries [tick, flags] or [tick, flags, value]; flags bit 1 held, 2 pressed, 4 released.
   * A Tick without an entry repeats the previous entry's held bit with pressed/released cleared and the
   * same value. value defaults to 1 when held, 0 otherwise. Ticks count from 0 (first replayed Tick).
   */
  readonly actions: Readonly<Record<string, readonly (readonly number[])[]>>;
  /** Per Axis: entries [tick, x, y] (2D) or [tick, v] (1D); the value holds until the next entry. */
  readonly axes: Readonly<Record<string, readonly (readonly number[])[]>>;
  /**
   * Input.tickDevice changes: entries [tick, device] with device one of "none", "keyboardMouse",
   * "gamepad", "touch"; the device holds until the next entry; before the first entry it is "none".
   * Required (an empty list is valid).
   */
  readonly devices: readonly (readonly [number, InputDevice])[];
  /** Optional regression expectations, written by `deno task recordings`. */
  readonly expect?: {
    /** name.value of the checked Entity. */
    readonly entity: string;
    readonly position: readonly [number, number, number];
    /** Meters; 1e-4 for QA-14. */
    readonly tolerance: number;
    /** hashWorld(world) after the last replayed Tick (uint32). */
    readonly stateHash?: number;
    readonly checkpoints?: readonly {
      readonly tick: number;
      readonly position: readonly [number, number, number];
    }[];
  };
}

/** Action entry flag: held at the latch. */
export const RECORDED_HELD = 1;
/** Action entry flag: pressed this Tick. */
export const RECORDED_PRESSED = 2;
/** Action entry flag: released this Tick. */
export const RECORDED_RELEASED = 4;

/** The device names a recording may contain, in `Input.device` order. */
export const RECORDED_DEVICES: readonly InputDevice[] = [
  "none",
  "keyboardMouse",
  "gamepad",
  "touch",
];

/** Validates JSON (format, version, tick ordering, flag bits, value shapes, device names); every problem in one TAE3006. */
export function parseInputRecording(value: unknown): InputRecording {
  const problems = findRecordingProblems(value);
  if (problems.length > 0) {
    throw inputErrors.invalidInputRecording({ site: "parseInputRecording()" }, problems);
  }
  return value as InputRecording;
}

/**
 * Internal: every format problem of `value` (empty when it is a valid v1 recording). Shared by
 * parseInputRecording and GameInput.replay, which adds the Game-specific checks.
 */
export function findRecordingProblems(value: unknown): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if (!isRecord(value)) {
    problem(problems, "", "an Input Recording object", value);
    return problems;
  }
  if (value.format !== INPUT_RECORDING_FORMAT) {
    problem(problems, "format", `"${INPUT_RECORDING_FORMAT}"`, value.format);
  }
  if (value.version !== 1) problem(problems, "version", "1", value.version);
  if (
    typeof value.tickRate !== "number" || !Number.isFinite(value.tickRate) || value.tickRate <= 0
  ) {
    problem(problems, "tickRate", "a positive number of Ticks per second", value.tickRate);
  }
  const ticks = Number.isSafeInteger(value.ticks) && (value.ticks as number) >= 0
    ? value.ticks as number
    : Infinity;
  if (ticks === Infinity) {
    problem(problems, "ticks", "a non-negative safe integer", value.ticks);
  }
  checkMeta(value.meta, problems);
  checkTracks("actions", value.actions, ticks, checkActionEntry, problems);
  checkTracks("axes", value.axes, ticks, checkAxisEntry, problems);
  checkDevices(value.devices, ticks, problems);
  if (value.expect !== undefined) checkExpect(value.expect, problems);
  return problems;
}

/** Internal: problems of a recording's `meta` alone (startRecording checks it up front). */
export function findMetaProblems(meta: unknown): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  checkMeta(meta, problems);
  return problems;
}

type EntryCheck = (path: string, entry: readonly unknown[], problems: ValidationProblem[]) => void;

function checkMeta(meta: unknown, problems: ValidationProblem[]): void {
  if (!isRecord(meta)) {
    problem(problems, "meta", "an object (may be empty)", meta);
    return;
  }
  for (const key of ["level", "perspective", "note"]) {
    if (meta[key] !== undefined && typeof meta[key] !== "string") {
      problem(problems, `meta.${key}`, "a string", meta[key]);
    }
  }
  if (meta.seed !== undefined && (typeof meta.seed !== "number" || !Number.isFinite(meta.seed))) {
    problem(problems, "meta.seed", "a finite number", meta.seed);
  }
  const startTick = meta.startTick;
  if (startTick !== undefined && !(Number.isSafeInteger(startTick) && (startTick as number) >= 0)) {
    problem(problems, "meta.startTick", "a non-negative integer", startTick);
  }
}

/** Per-name tracks of entries whose first element is a strictly increasing Tick below `ticks`. */
function checkTracks(
  key: "actions" | "axes",
  tracks: unknown,
  ticks: number,
  checkEntry: EntryCheck,
  problems: ValidationProblem[],
): void {
  if (!isRecord(tracks)) {
    problem(problems, key, "an object of name -> entries", tracks);
    return;
  }
  for (const [name, entries] of Object.entries(tracks)) {
    const path = `${key}.${name}`;
    if (!Array.isArray(entries)) {
      problem(problems, path, "a list of entries", entries);
      continue;
    }
    let previousTick = -1;
    let length = -1;
    entries.forEach((entry: unknown, index) => {
      const at = `${path}[${index}]`;
      if (!Array.isArray(entry)) {
        problem(problems, at, "an entry array", entry);
        return;
      }
      previousTick = checkEntryTick(at, entry[0], previousTick, ticks, problems);
      if (key === "axes") {
        if (length !== -1 && entry.length !== length) {
          problem(problems, at, `${length} elements like the earlier entries`, entry.length);
        }
        length = entry.length;
      }
      checkEntry(at, entry, problems);
    });
  }
}

/** Checks one entry's Tick; returns the Tick to compare the next entry with. */
function checkEntryTick(
  path: string,
  tick: unknown,
  previousTick: number,
  ticks: number,
  problems: ValidationProblem[],
): number {
  if (!Number.isSafeInteger(tick) || (tick as number) < 0) {
    problem(problems, `${path}[0]`, "a non-negative integer Tick", tick);
    return previousTick;
  }
  const value = tick as number;
  if (value <= previousTick) {
    problem(problems, `${path}[0]`, `a Tick after ${previousTick} (entries are sorted)`, tick);
  } else if (value >= ticks) {
    problem(problems, `${path}[0]`, `a Tick below ticks (${ticks})`, tick);
  }
  return Math.max(previousTick, value);
}

function checkActionEntry(path: string, entry: readonly unknown[], problems: ValidationProblem[]) {
  if (entry.length !== 2 && entry.length !== 3) {
    problem(problems, path, "[tick, flags] or [tick, flags, value]", `${entry.length} elements`);
    return;
  }
  const flags = entry[1];
  if (!Number.isInteger(flags) || (flags as number) < 0 || (flags as number) > 7) {
    problem(problems, `${path}[1]`, "flags 0..7 (1 held, 2 pressed, 4 released)", flags);
  }
  if (entry.length === 3) {
    const value = entry[2];
    if (typeof value !== "number" || !(value >= 0 && value <= 1)) {
      problem(problems, `${path}[2]`, "a value in 0..1", value);
    }
  }
}

function checkAxisEntry(path: string, entry: readonly unknown[], problems: ValidationProblem[]) {
  if (entry.length !== 2 && entry.length !== 3) {
    problem(problems, path, "[tick, v] (1D) or [tick, x, y] (2D)", `${entry.length} elements`);
    return;
  }
  for (let i = 1; i < entry.length; i++) {
    if (typeof entry[i] !== "number" || !Number.isFinite(entry[i])) {
      problem(problems, `${path}[${i}]`, "a finite number", entry[i]);
    }
  }
}

function checkDevices(devices: unknown, ticks: number, problems: ValidationProblem[]): void {
  if (!Array.isArray(devices)) {
    problem(problems, "devices", "a list of [tick, device] entries (may be empty)", devices);
    return;
  }
  let previousTick = -1;
  devices.forEach((entry: unknown, index) => {
    const at = `devices[${index}]`;
    if (!Array.isArray(entry) || entry.length !== 2) {
      problem(problems, at, "[tick, device]", entry);
      return;
    }
    previousTick = checkEntryTick(at, entry[0], previousTick, ticks, problems);
    if (!(RECORDED_DEVICES as readonly unknown[]).includes(entry[1])) {
      const names = RECORDED_DEVICES.map((name) => `"${name}"`).join(", ");
      problem(problems, `${at}[1]`, `one of ${names}`, entry[1]);
    }
  });
}

function checkExpect(expect: unknown, problems: ValidationProblem[]): void {
  if (!isRecord(expect)) {
    problem(problems, "expect", "an object", expect);
    return;
  }
  if (typeof expect.entity !== "string") {
    problem(problems, "expect.entity", "a string", expect.entity);
  }
  checkPosition("expect.position", expect.position, problems);
  const tolerance = expect.tolerance;
  if (typeof tolerance !== "number" || !Number.isFinite(tolerance) || tolerance < 0) {
    problem(problems, "expect.tolerance", "a non-negative number of meters", tolerance);
  }
  const hash = expect.stateHash;
  if (
    hash !== undefined &&
    (!Number.isInteger(hash) || (hash as number) < 0 || (hash as number) > 0xffffffff)
  ) {
    problem(problems, "expect.stateHash", "a uint32", hash);
  }
  if (expect.checkpoints === undefined) return;
  if (!Array.isArray(expect.checkpoints)) {
    problem(problems, "expect.checkpoints", "a list of { tick, position }", expect.checkpoints);
    return;
  }
  expect.checkpoints.forEach((checkpoint: unknown, index) => {
    const at = `expect.checkpoints[${index}]`;
    if (!isRecord(checkpoint)) {
      problem(problems, at, "{ tick, position }", checkpoint);
      return;
    }
    if (!Number.isSafeInteger(checkpoint.tick) || (checkpoint.tick as number) < 0) {
      problem(problems, `${at}.tick`, "a non-negative integer Tick", checkpoint.tick);
    }
    checkPosition(`${at}.position`, checkpoint.position, problems);
  });
}

function checkPosition(path: string, position: unknown, problems: ValidationProblem[]): void {
  const valid = Array.isArray(position) && position.length === 3 &&
    position.every((n) => typeof n === "number" && Number.isFinite(n));
  if (!valid) problem(problems, path, "[x, y, z] with finite numbers", position);
}

function problem(
  problems: ValidationProblem[],
  path: string,
  expected: string,
  received: unknown,
): void {
  const where = path === "" ? "The recording" : path;
  problems.push({
    path,
    message: `${where} must be ${expected}.`,
    expected,
    received: describeValue(received),
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
