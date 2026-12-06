/**
 * Validation helpers of the Input Recording format (M02 §9.4, M20 §7): sparse Action and Axis
 * tracks, the Tick device list, the regression expectations and the problem builder. Shared by
 * `input_recording.ts` (the top-level slot 0 stream) and `recording_streams.ts` (the extra Local
 * Player streams of version 2).
 *
 * Internal module (not exported from mod.ts).
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { describeValue } from "../bindings.ts";
import type { InputDevice } from "../input_state.ts";

/** The device names a recording may contain, in `Input.device` order. */
export const RECORDED_DEVICES: readonly InputDevice[] = [
  "none",
  "keyboardMouse",
  "gamepad",
  "touch",
];

/** Checks one entry of a track (after its Tick). */
type EntryCheck = (path: string, entry: readonly unknown[], problems: ValidationProblem[]) => void;

/**
 * Checks the `actions`, `axes` and `devices` of one stream. `prefix` is prepended to every path
 * (`""` for slot 0, `"localPlayers[0]."` for a stream); entry Ticks must lie below `ticks`.
 */
export function checkStream(
  prefix: string,
  stream: Record<string, unknown>,
  ticks: number,
  problems: ValidationProblem[],
): void {
  checkTracks(`${prefix}actions`, stream.actions, ticks, checkActionEntry, problems);
  checkTracks(`${prefix}axes`, stream.axes, ticks, checkAxisEntry, problems);
  checkDevices(`${prefix}devices`, stream.devices, ticks, problems);
}

/** Per-name tracks of entries whose first element is a strictly increasing Tick below `ticks`. */
function checkTracks(
  key: string,
  tracks: unknown,
  ticks: number,
  checkEntry: EntryCheck,
  problems: ValidationProblem[],
): void {
  if (!isRecord(tracks)) {
    problem(problems, key, "an object of name -> entries", tracks);
    return;
  }
  const isAxes = checkEntry === checkAxisEntry;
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
      if (isAxes) {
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

function checkDevices(
  key: string,
  devices: unknown,
  ticks: number,
  problems: ValidationProblem[],
): void {
  if (!Array.isArray(devices)) {
    problem(problems, key, "a list of [tick, device] entries (may be empty)", devices);
    return;
  }
  let previousTick = -1;
  devices.forEach((entry: unknown, index) => {
    const at = `${key}[${index}]`;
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

/** Checks `expect`: v1's fields plus the optional `entities` of extra Player Characters (v2). */
export function checkExpect(expect: unknown, problems: ValidationProblem[]): void {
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
  checkTickPositions(expect.checkpoints, problems);
  checkEntityPositions(expect.entities, problems);
}

function checkTickPositions(checkpoints: unknown, problems: ValidationProblem[]): void {
  if (checkpoints === undefined) return;
  if (!Array.isArray(checkpoints)) {
    problem(problems, "expect.checkpoints", "a list of { tick, position }", checkpoints);
    return;
  }
  checkpoints.forEach((checkpoint: unknown, index) => {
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

function checkEntityPositions(entities: unknown, problems: ValidationProblem[]): void {
  if (entities === undefined) return;
  if (!Array.isArray(entities)) {
    problem(problems, "expect.entities", "a list of { entity, position }", entities);
    return;
  }
  entities.forEach((entry: unknown, index) => {
    const at = `expect.entities[${index}]`;
    if (!isRecord(entry)) {
      problem(problems, at, "{ entity, position }", entry);
      return;
    }
    if (typeof entry.entity !== "string") {
      problem(problems, `${at}.entity`, "a string", entry.entity);
    }
    checkPosition(`${at}.position`, entry.position, problems);
  });
}

function checkPosition(path: string, position: unknown, problems: ValidationProblem[]): void {
  const valid = Array.isArray(position) && position.length === 3 &&
    position.every((n) => typeof n === "number" && Number.isFinite(n));
  if (!valid) problem(problems, path, "[x, y, z] with finite numbers", position);
}

/** Appends one problem: `path` must be `expected`, got `received`. */
export function problem(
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

/** A plain object (not null, not an array). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
