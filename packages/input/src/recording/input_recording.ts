/**
 * Input Recording format (INP-12, QA-14, QA-20; M02 contract §9.4, ADR 0031, M20 contract §7): a
 * sparse JSON record of the latched per-Tick input, including the Tick-latched device, so a replay
 * reproduces the recorded Ticks bit-exactly. Version 2 adds one stream per extra Local Player;
 * version 1 files parse as version 2 without changes. The track checks live in
 * `recording_checks.ts`, the Local Player stream checks in `recording_streams.ts`.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { inputErrors } from "../input_errors.ts";
import type { InputDevice } from "../input_state.ts";
import { checkExpect, checkStream, isRecord, problem } from "./recording_checks.ts";
import { checkLocalPlayerStreams } from "./recording_streams.ts";

export { RECORDED_DEVICES } from "./recording_checks.ts";

/** The `format` value of every Input Recording. */
export const INPUT_RECORDING_FORMAT = "toyart-input-recording" as const;

/** The newest Input Recording format version (older versions migrate on parse). */
export const INPUT_RECORDING_VERSION = 2;

/** Context for replay harnesses (unchanged from v1). */
export interface InputRecordingMeta {
  /** The Level it was recorded in; checked by replayRecording (TAE9008). */
  readonly level?: string;
  /** The Game seed. */
  readonly seed?: number;
  /** The camera perspective. */
  readonly perspective?: string;
  /** Free text. */
  readonly note?: string;
  /**
   * Game Tick of the first recorded Tick, written by the recorder only when it is not 0 (absent
   * means 0). Press stamps, timers and platform phases count absolute Ticks, so only a recording
   * that starts at Tick 0 of a fresh Game replays through replayRecording (TAE9009).
   */
  readonly startTick?: number;
}

/**
 * Per Action: entries [tick, flags] or [tick, flags, value]; flags bit 1 held, 2 pressed, 4
 * released. A Tick without an entry repeats the previous entry's held bit with pressed/released
 * cleared and the same value. value defaults to 1 when held, 0 otherwise. Ticks count from 0
 * (first replayed Tick of the stream).
 */
export type RecordedActions = Readonly<Record<string, readonly (readonly number[])[]>>;

/** Per Axis: entries [tick, x, y] (2D) or [tick, v] (1D); the value holds until the next entry. */
export type RecordedAxes = Readonly<Record<string, readonly (readonly number[])[]>>;

/**
 * Input.tickDevice changes: entries [tick, device] with device one of "none", "keyboardMouse",
 * "gamepad", "touch"; the device holds until the next entry; before the first entry it is "none".
 * Required (an empty list is valid).
 */
export type RecordedDevices = readonly (readonly [number, InputDevice])[];

/** Optional regression expectations, written by `deno task recordings`. */
export interface InputRecordingExpect {
  /** name.value of the checked Entity. */
  readonly entity: string;
  /** Its position after the last replayed Tick. */
  readonly position: readonly [number, number, number];
  /** Meters; 1e-4 for QA-14. */
  readonly tolerance: number;
  /** hashWorld(world) after the last replayed Tick (uint32). */
  readonly stateHash?: number;
  /** Positions of the checked Entity at given Ticks. */
  readonly checkpoints?: readonly {
    readonly tick: number;
    readonly position: readonly [number, number, number];
  }[];
  /** Extra Player Characters (M20 §7.1), by `slot:<n>` in place of a Stable ID. */
  readonly entities?: readonly {
    readonly entity: string;
    readonly position: readonly [number, number, number];
  }[];
}

/**
 * One extra Local Player's stream in an Input Recording v2 (M20 §7.1). Its entry Ticks count from
 * its `joinTick` (entry Tick 0 is this Player's first latch).
 */
export interface InputRecordingStream {
  /** The extra Player's slot. */
  readonly slot: 1 | 2 | 3;
  /** The recording Tick of this Player's first latch. */
  readonly joinTick: number;
  /** The recording Tick after its last latch; omitted when it stayed to the end. */
  readonly leaveTick?: number;
  /** This slot's Actions. */
  readonly actions: RecordedActions;
  /** This slot's Axes. */
  readonly axes: RecordedAxes;
  /** This slot's Tick device changes. */
  readonly devices: RecordedDevices;
}

/**
 * Sparse record of latched input per Tick, format version 2 (M20 §7.1). JSON as stored under
 * apps/sandbox/recordings/. The top-level streams are slot 0's (exactly the v1 fields, so a v1
 * file is a valid v2 document after `parseInputRecording`); `localPlayers` adds one stream per
 * extra Local Player.
 */
export interface InputRecording {
  /** Always "toyart-input-recording". */
  readonly format: "toyart-input-recording";
  /** Format version 2 (version 1 migrates without changes). */
  readonly version: 2;
  /** Ticks per second the recording was made at. */
  readonly tickRate: number;
  /** Number of Ticks recorded. */
  readonly ticks: number;
  /** Context for replay harnesses. */
  readonly meta: InputRecordingMeta;
  /** Slot 0's Actions. */
  readonly actions: RecordedActions;
  /** Slot 0's Axes. */
  readonly axes: RecordedAxes;
  /** Slot 0's Tick device changes. */
  readonly devices: RecordedDevices;
  /** One stream per extra Local Player, in join order. Omitted when there are none. */
  readonly localPlayers?: readonly InputRecordingStream[];
  /** Optional regression expectations, written by `deno task recordings`. */
  readonly expect?: InputRecordingExpect;
}

/** Action entry flag: held at the latch. */
export const RECORDED_HELD = 1;
/** Action entry flag: pressed this Tick. */
export const RECORDED_PRESSED = 2;
/** Action entry flag: released this Tick. */
export const RECORDED_RELEASED = 4;

/**
 * Validates JSON (format, version 1 or 2, tick ordering, flag bits, value shapes, device names,
 * Local Player streams); every problem in one TAE3006. Returns version 2: a version 1 document
 * comes back with `version: 2` and its fields unchanged (M20 §7.2).
 */
export function parseInputRecording(value: unknown): InputRecording {
  const problems = findRecordingProblems(value);
  if (problems.length > 0) {
    throw inputErrors.invalidInputRecording({ site: "parseInputRecording()" }, problems);
  }
  return migrateInputRecording(value as InputRecording | { readonly version: 1 });
}

/**
 * Internal: a valid recording of any version as version 2 (the same object when it already is).
 * Version 1 differs only in its `version` and has no `localPlayers`.
 */
export function migrateInputRecording(
  recording: InputRecording | { readonly version: 1 },
): InputRecording {
  if (recording.version === INPUT_RECORDING_VERSION) return recording as InputRecording;
  return { ...(recording as unknown as InputRecording), version: INPUT_RECORDING_VERSION };
}

/**
 * Internal: every format problem of `value` (empty when it is a valid version 1 or 2 recording).
 * Shared by parseInputRecording and GameInput.replay, which adds the Game-specific checks.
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
  const version = value.version;
  if (version !== 1 && version !== 2) problem(problems, "version", "1 or 2", version);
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
  checkStream("", value, ticks, problems);
  if (version === 1 && value.localPlayers !== undefined) {
    problem(
      problems,
      "localPlayers",
      "absent in version 1 (Local Player streams are v2)",
      "a list",
    );
  } else {
    checkLocalPlayerStreams(value.localPlayers, ticks, problems);
  }
  if (value.expect !== undefined) checkExpect(value.expect, problems);
  return problems;
}

/** Internal: problems of a recording's `meta` alone (startRecording checks it up front). */
export function findMetaProblems(meta: unknown): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  checkMeta(meta, problems);
  return problems;
}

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
