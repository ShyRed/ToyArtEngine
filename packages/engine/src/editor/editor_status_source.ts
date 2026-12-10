/**
 * `EditorHost.status` (M22 §8.2): what the editor's status bar reads each animation frame, from
 * the engine's renderer (fps, Quality), `game.room` (connection, RTT) and `game.work` (the Work
 * Queues with pending items). `fps()` is the mean of the renderer's fps over the last
 * {@link STATUS_FPS_WINDOW_MS} of calls.
 *
 * Internal module.
 *
 * @module
 */

import type { WorkQueues } from "@toyart/core";
import type { RealtimeStatus } from "@toyart/net";

/** Window of the status bar's fps mean, ms (M22 §8.2: a 1 s average). */
export const STATUS_FPS_WINDOW_MS = 1000;

/** The engine twin of the editor's `EditorStatusSource` (M22 §8.2). */
export interface EngineEditorStatus {
  fps(): number;
  quality(): string;
  connection(): {
    readonly state: "offline" | "connecting" | "online";
    readonly rttMs?: number;
  };
  jobs(): readonly { readonly name: string; readonly pending: number }[];
}

/** What the status source reads from the Game. */
export interface StatusSourceGame {
  readonly renderer: { readonly quality: string; readonly stats: { readonly fps: number } };
  readonly room: {
    readonly status: RealtimeStatus | "offline";
    readonly realtime: { readonly clock: { readonly rttMs: number } } | null;
  };
  readonly work: Pick<WorkQueues, "list">;
}

/** The status bar's connection state of a `game.room` status. */
export function connectionState(
  status: RealtimeStatus | "offline",
): "offline" | "connecting" | "online" {
  switch (status) {
    case "connected":
      return "online";
    case "connecting":
    case "reconnecting":
      return "connecting";
    default:
      return "offline";
  }
}

/** The status source over `game`; `now` is the clock of the fps window (ms). */
export function createEditorStatusSource(
  game: StatusSourceGame,
  now: () => number = () => performance.now(),
): EngineEditorStatus {
  const samples: { time: number; fps: number }[] = [];
  return {
    fps() {
      const time = now();
      samples.push({ time, fps: game.renderer.stats.fps });
      while (samples.length > 1 && time - samples[0].time > STATUS_FPS_WINDOW_MS) samples.shift();
      let sum = 0;
      for (const sample of samples) sum += sample.fps;
      return sum / samples.length;
    },
    quality: () => game.renderer.quality,
    connection() {
      const state = connectionState(game.room.status);
      const rttMs = game.room.realtime?.clock.rttMs;
      return state === "online" && rttMs !== undefined && Number.isFinite(rttMs)
        ? { state, rttMs }
        : { state };
    },
    jobs() {
      const jobs: { name: string; pending: number }[] = [];
      for (const queue of game.work.list()) {
        const pending = queue.pending();
        if (pending > 0) jobs.push({ name: queue.name, pending });
      }
      return jobs;
    },
  };
}
