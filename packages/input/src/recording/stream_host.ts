/**
 * The seam between slot 0's recording and replay and the Local Player driver (M20 §7.3, §7.4):
 * the `input` Resource forwards its recording and replay calls to the installed host so one
 * `startRecording()` / `stopRecording()` covers every Local Player, and one `replay()` drives the
 * extra Players' streams. Without a host (local co-op off) recordings have no `localPlayers`.
 *
 * Internal module (not exported from mod.ts).
 *
 * @module
 */

import type { InputRecording, InputRecordingStream } from "./input_recording.ts";

/** Implemented by the Local Player driver; installed on slot 0's runtime. */
export interface RecordingStreamHost {
  /** Slot 0 started recording: record a stream for every slot joined now or later. */
  startRecording(): void;
  /** Slot 0 stopped recording: the finished streams in join order (empty when none). */
  stopRecording(): readonly InputRecordingStream[];
  /**
   * Validates the recording's streams for this Game (TAE3006, TAE3007) without changing anything;
   * called before slot 0's replay starts.
   */
  checkReplay(recording: InputRecording): void;
  /** Slot 0 started replaying `recording` (already checked): drive its streams from the next latch. */
  startReplay(recording: InputRecording): void;
  /** Slot 0's replay was stopped early: stop every stream. */
  stopReplay(): void;
}
