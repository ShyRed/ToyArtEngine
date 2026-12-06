/**
 * Latch-side recorder (INP-12; M02 contract §9.4): at the end of every `input.latch` it compares
 * each Action's and Axis's latched Tick view, and `Input.tickDevice`, with the previous Tick and
 * appends an entry only on change. A one-Tick tap (pressed and released, not held) is recorded
 * exactly as flags 6, which the `press({ ticks })` injection cannot express.
 *
 * Internal module (not exported from mod.ts). Appending entries allocates, but only when input
 * changes; recording is not on the PERF-05 hot path.
 *
 * @module
 */

import type { ActionSlot, AxisSlot } from "../input_slots.ts";
import type { InputDevice } from "../input_state.ts";
import {
  INPUT_RECORDING_FORMAT,
  INPUT_RECORDING_VERSION,
  type InputRecording,
  RECORDED_HELD,
  RECORDED_PRESSED,
  RECORDED_RELEASED,
} from "./input_recording.ts";

/** What a Tick without an entry repeats: the previous entry's held bit and value. */
interface ActionTrack {
  readonly slot: ActionSlot;
  readonly entries: number[][];
  held: boolean;
  value: number;
}

interface AxisTrack {
  readonly slot: AxisSlot;
  readonly entries: number[][];
  x: number;
  y: number;
}

/** Records the latched Tick views of one runtime from the next latch on. */
export class InputRecorder {
  readonly #tickRate: number;
  readonly #meta: InputRecording["meta"];
  readonly #actions: ActionTrack[];
  readonly #axes: AxisTrack[];
  readonly #devices: [number, InputDevice][] = [];
  #device: InputDevice = "none";
  #ticks = 0;
  /** Game Tick of the first capture (meta.startTick when not 0). */
  #startTick = 0;

  constructor(
    actions: readonly ActionSlot[],
    axes: readonly AxisSlot[],
    tickRate: number,
    meta: InputRecording["meta"],
  ) {
    this.#tickRate = tickRate;
    this.#meta = copyMeta(meta);
    this.#actions = actions.map((slot) => ({ slot, entries: [], held: false, value: 0 }));
    this.#axes = axes.map((slot) => ({ slot, entries: [], x: 0, y: 0 }));
  }

  /** Ticks captured so far. */
  get ticks(): number {
    return this.#ticks;
  }

  /**
   * Called at the end of `input.latch`, after the Tick views and `tickDevice` are final;
   * `gameTick` is the Tick being latched.
   */
  capture(tickDevice: InputDevice, gameTick: number): void {
    const tick = this.#ticks;
    if (tick === 0) this.#startTick = gameTick;
    for (const track of this.#actions) captureAction(track, tick);
    for (const track of this.#axes) captureAxis(track, tick);
    if (tickDevice !== this.#device) {
      this.#device = tickDevice;
      this.#devices.push([tick, tickDevice]);
    }
    this.#ticks += 1;
  }

  /** The recording so far (JSON-safe; later captures do not change it). */
  finish(): InputRecording {
    const actions: Record<string, number[][]> = {};
    for (const track of this.#actions) actions[track.slot.name] = track.entries.map(copyEntry);
    const axes: Record<string, number[][]> = {};
    for (const track of this.#axes) axes[track.slot.name] = track.entries.map(copyEntry);
    return {
      format: INPUT_RECORDING_FORMAT,
      version: INPUT_RECORDING_VERSION,
      tickRate: this.#tickRate,
      ticks: this.#ticks,
      meta: this.#startTick === 0
        ? copyMeta(this.#meta)
        : { ...copyMeta(this.#meta), startTick: this.#startTick },
      actions,
      axes,
      devices: this.#devices.map(([tick, device]) => [tick, device] as const),
    };
  }
}

function captureAction(track: ActionTrack, tick: number): void {
  const view = track.slot.tick;
  const unchanged = view.held === track.held && !view.pressed && !view.released &&
    view.value === track.value;
  if (unchanged) return;
  const flags = (view.held ? RECORDED_HELD : 0) | (view.pressed ? RECORDED_PRESSED : 0) |
    (view.released ? RECORDED_RELEASED : 0);
  const defaultValue = view.held ? 1 : 0;
  track.entries.push(
    view.value === defaultValue ? [tick, flags] : [tick, flags, view.value],
  );
  track.held = view.held;
  track.value = view.value;
}

function captureAxis(track: AxisTrack, tick: number): void {
  const view = track.slot.tick;
  if (view.x === track.x && view.y === track.y) return;
  track.x = view.x;
  track.y = view.y;
  track.entries.push(track.slot.dimension === "1d" ? [tick, view.x] : [tick, view.x, view.y]);
}

function copyEntry(entry: readonly number[]): number[] {
  return entry.slice();
}

/** The known meta fields only (JSON-safe), without undefined members; startTick is the recorder's. */
function copyMeta(meta: InputRecording["meta"]): InputRecording["meta"] {
  const copy: { level?: string; seed?: number; perspective?: string; note?: string } = {};
  if (meta.level !== undefined) copy.level = meta.level;
  if (meta.seed !== undefined) copy.seed = meta.seed;
  if (meta.perspective !== undefined) copy.perspective = meta.perspective;
  if (meta.note !== undefined) copy.note = meta.note;
  return copy;
}
