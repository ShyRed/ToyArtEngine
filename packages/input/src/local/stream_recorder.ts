/**
 * Per-slot recording streams (M20 §7.3): while slot 0 records, every extra Local Player joined at
 * the start or later records its own Input with its own recorder. A stream's `joinTick` is the
 * recording Tick of its first latch, its `leaveTick` the recording Tick after its last latch (when
 * it left before the end); its entry Ticks count from its `joinTick`. `stop` returns the streams in
 * join order.
 *
 * Recording Ticks count slot 0's latches since `startRecording`, which slot 0's recorder captures
 * one for one.
 *
 * @module
 */

import type { InputRuntime } from "../input_runtime.ts";
import type { InputRecording, InputRecordingStream } from "../recording/input_recording.ts";
import type { LocalPlayerSlot } from "./local_player_types.ts";

/** A slot being recorded: its Input and the recording Tick of its first latch (null before it). */
interface RecordingSlot {
  readonly input: InputRuntime;
  joinTick: number | null;
}

/** Records one stream per extra Local Player while slot 0 records. */
export class StreamRecorder {
  #recording = false;
  /** Slot 0 latches since start (the next latch's recording Tick). */
  #latches = 0;
  readonly #slots = new Map<LocalPlayerSlot, RecordingSlot>();
  #finished: InputRecordingStream[] = [];

  /** True between start and stop. */
  get recording(): boolean {
    return this.#recording;
  }

  /** Slot 0 started recording; `joined` are the extra Players joined now. */
  start(joined: Iterable<{ readonly slot: LocalPlayerSlot; readonly input: InputRuntime }>): void {
    this.#recording = true;
    this.#latches = 0;
    this.#finished = [];
    this.#slots.clear();
    for (const { slot, input } of joined) this.join(slot, input);
  }

  /** A Player joined (or was there at start): records its Input from its next latch. */
  join(slot: LocalPlayerSlot, input: InputRuntime): void {
    if (!this.#recording) return;
    input.startRecording();
    this.#slots.set(slot, { input, joinTick: null });
  }

  /** After every slot latched (end of `input.latch`): stamps the first latch of new streams. */
  afterLatch(): void {
    if (!this.#recording) return;
    const tick = this.#latches;
    this.#latches += 1;
    for (const entry of this.#slots.values()) entry.joinTick ??= tick;
  }

  /** A Player left: its stream ends at the next recording Tick. */
  leave(slot: LocalPlayerSlot): void {
    const entry = this.#slots.get(slot);
    if (entry === undefined) return;
    this.#slots.delete(slot);
    const recording = entry.input.stopRecording();
    if (entry.joinTick === null) return;
    this.#finished.push(toStream(slot, entry.joinTick, recording, this.#latches));
  }

  /** Slot 0 stopped recording: every stream, in join order (then slot order). */
  stop(): readonly InputRecordingStream[] {
    if (!this.#recording) return [];
    for (const [slot, entry] of this.#slots) {
      const recording = entry.input.stopRecording();
      if (entry.joinTick !== null) this.#finished.push(toStream(slot, entry.joinTick, recording));
    }
    this.#slots.clear();
    this.#recording = false;
    const streams = this.#finished;
    this.#finished = [];
    return streams.sort((a, b) => a.joinTick - b.joinTick || a.slot - b.slot);
  }
}

/** One finished stream from a slot's own recording. */
function toStream(
  slot: LocalPlayerSlot,
  joinTick: number,
  recording: InputRecording,
  leaveTick?: number,
): InputRecordingStream {
  const tracks = { actions: recording.actions, axes: recording.axes, devices: recording.devices };
  const extraSlot = slot as 1 | 2 | 3;
  return leaveTick === undefined
    ? { slot: extraSlot, joinTick, ...tracks }
    : { slot: extraSlot, joinTick, leaveTick, ...tracks };
}
