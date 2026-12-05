/**
 * The ring behind `__toyart.audio.recentPlays()` (M14 contract §16.4). It loads with the lazy
 * audio entry (`audio_lazy.ts`): voices only start once the runtime exists, and the runtime comes
 * from that entry, so the ring is created when the first voice starts.
 *
 * @module
 */

import type { AudioVoiceStart, PlayBusName } from "@toyart/audio";
import type { AudioPlayRecord } from "./automation_audio.ts";

/** Voice starts kept by `recentPlays()`. */
export const RECENT_PLAYS = 64;

/** A ring of the last {@link RECENT_PLAYS} voice starts (records reused, no allocation per voice). */
export class RecentPlays {
  readonly #records: { -readonly [K in keyof AudioPlayRecord]: AudioPlayRecord[K] }[] = Array
    .from({ length: RECENT_PLAYS }, () => ({
      key: "",
      bus: "sfx" as PlayBusName,
      volumeDb: 0,
      pitch: 1,
      entity: null,
      time: 0,
    }));
  #next = 0;
  #count = 0;

  /** Records one voice start (copies its fields). */
  push(voice: AudioVoiceStart): void {
    const record = this.#records[this.#next];
    record.key = voice.key;
    record.bus = voice.bus;
    record.volumeDb = voice.volumeDb;
    record.pitch = voice.pitch;
    record.entity = voice.entity;
    record.time = voice.timeS;
    this.#next = (this.#next + 1) % RECENT_PLAYS;
    this.#count = Math.min(this.#count + 1, RECENT_PLAYS);
  }

  /** Copies of the records, oldest first. */
  list(): AudioPlayRecord[] {
    const first = (this.#next - this.#count + RECENT_PLAYS) % RECENT_PLAYS;
    const list: AudioPlayRecord[] = [];
    for (let i = 0; i < this.#count; i++) {
      list.push({ ...this.#records[(first + i) % RECENT_PLAYS] });
    }
    return list;
  }
}
