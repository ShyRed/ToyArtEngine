/**
 * Per-slot replay (M20 §7.4): while slot 0 replays a recording with `localPlayers`, each stream's
 * slot joins with `{ kind: "none" }` at the latch of its `joinTick` (emitting the join like a live
 * join, so spawns run), replays its stream on its own Input, and leaves at the latch of its
 * `leaveTick`. Stream slots are reserved for the whole replay, so a live join never takes one.
 *
 * Recording Ticks count slot 0's latches since `replay()`, which slot 0's replayer applies one for
 * one.
 *
 * @module
 */

import { inputErrors } from "../input_errors.ts";
import type { InputRuntime } from "../input_runtime.ts";
import type { InputRecording, InputRecordingStream } from "../recording/input_recording.ts";
import { INPUT_RECORDING_FORMAT, INPUT_RECORDING_VERSION } from "../recording/recording_format.ts";
import type { LocalPlayerSlot } from "./local_player_types.ts";

/** What the replayer needs from the driver. */
export interface StreamReplayHost {
  /** Most Players at once. */
  readonly max: number;
  /** True when `slot` has joined. */
  isJoined(slot: LocalPlayerSlot): boolean;
  /** Joins `slot` with `{ kind: "none" }` inside `input.latch`; returns its Input. */
  joinForReplay(slot: LocalPlayerSlot): InputRuntime;
  /** Removes `slot` inside `input.latch`. */
  leaveForReplay(slot: LocalPlayerSlot): void;
}

/** One stream ready to play: its slot, Tick bounds and its own single-stream recording. */
interface PreparedStream {
  readonly slot: LocalPlayerSlot;
  readonly joinTick: number;
  readonly leaveTick: number | undefined;
  readonly recording: InputRecording;
}

/** Plays the extra Local Player streams of one recording. */
export class StreamReplayer {
  readonly #host: StreamReplayHost;
  #streams: readonly PreparedStream[] | null = null;
  /** The last recording Tick with a join or leave or replayed input. */
  #lastTick = 0;
  #latches = 0;

  constructor(host: StreamReplayHost) {
    this.#host = host;
  }

  /** True while streams play. */
  get active(): boolean {
    return this.#streams !== null;
  }

  /** True when a running replay reserves `slot`. */
  reserves(slot: number): boolean {
    // A plain loop: a closure here would allocate a context on every call (per pad per Frame).
    const streams = this.#streams;
    if (streams === null) return false;
    for (let i = 0; i < streams.length; i++) if (streams[i].slot === slot) return true;
    return false;
  }

  /**
   * TAE3007 when a stream's slot is at or above `max` or already joined; TAE3006 (through
   * `slot0.checkReplay`) when a stream names Actions or Axes this Game lacks.
   */
  check(recording: InputRecording, slot0: InputRuntime): void {
    for (const stream of prepare(recording)) {
      if (stream.slot >= this.#host.max || this.#host.isJoined(stream.slot)) {
        throw inputErrors.inputRecordingConflict({
          method: "input.replay()",
          state: stream.slot >= this.#host.max
            ? `limited to ${this.#host.max} Local Players (the recording has Player ${
              stream.slot + 1
            })`
            : `holding Player ${stream.slot + 1} live (the recording replays that slot)`,
        });
      }
      slot0.checkReplay(stream.recording);
    }
  }

  /** Starts playing the streams from the next latch (the recording is checked). */
  start(recording: InputRecording): void {
    this.#streams = prepare(recording);
    this.#lastTick = this.#streams.reduce(
      (last, stream) => Math.max(last, stream.leaveTick ?? 0),
      recording.ticks - 1,
    );
    this.#latches = 0;
  }

  /** Stops early: slots joined by the replay stop replaying and stay joined. */
  stop(inputOf: (slot: LocalPlayerSlot) => InputRuntime | null): void {
    const streams = this.#streams;
    this.#streams = null;
    if (streams === null) return;
    for (const stream of streams) inputOf(stream.slot)?.stopReplay();
  }

  /** At the start of the extra slots' latch: leaves, then joins of this recording Tick. */
  beforeLatch(): void {
    const streams = this.#streams;
    if (streams === null) return;
    const tick = this.#latches;
    this.#latches += 1;
    for (const stream of streams) {
      if (stream.leaveTick === tick && this.#host.isJoined(stream.slot)) {
        this.#host.leaveForReplay(stream.slot);
      }
    }
    for (const stream of streams) {
      if (stream.joinTick === tick) this.#host.joinForReplay(stream.slot).replay(stream.recording);
    }
    if (tick >= this.#lastTick) this.#streams = null;
  }
}

/** Each stream as its own single-stream recording (entry Ticks already count from joinTick). */
function prepare(recording: InputRecording): PreparedStream[] {
  return (recording.localPlayers ?? []).map((stream: InputRecordingStream) => ({
    slot: stream.slot,
    joinTick: stream.joinTick,
    leaveTick: stream.leaveTick,
    recording: {
      format: INPUT_RECORDING_FORMAT,
      version: INPUT_RECORDING_VERSION,
      tickRate: recording.tickRate,
      ticks: (stream.leaveTick ?? recording.ticks) - stream.joinTick,
      meta: {},
      actions: stream.actions,
      axes: stream.axes,
      devices: stream.devices,
    },
  }));
}
