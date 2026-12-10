/**
 * The status bar's text (EDT-29, M22 §8.2), pure: selection count, snapping, Quality, fps over
 * the last second, connection with RTT, unsaved changes and background jobs (the sum of pending
 * Work Queues, with a tooltip listing them).
 *
 * @module
 */

import type { EditorStatusSource } from "../host.ts";

/** What the status bar shows, as text. */
export interface StatusText {
  readonly selection: string;
  readonly snap: string;
  readonly quality: string;
  readonly fps: string;
  readonly connection: string;
  readonly unsaved: string;
  readonly jobs: string;
  /** One line per non-empty Work Queue ("generation: 3"), for the jobs tooltip. */
  readonly jobsDetail: string;
}

/** A status source for hosts that have none yet (an engine before M22): offline, no jobs. */
export const NO_STATUS: EditorStatusSource = {
  fps: () => 0,
  quality: () => "unknown",
  connection: () => ({ state: "offline" }),
  jobs: () => [],
};

/** The inputs besides the host's status source. */
export interface StatusInput {
  readonly selected: number;
  readonly snap: boolean;
  readonly snapScale: number;
  /** The editor's Quality preview, or null. */
  readonly qualityPreview: string | null;
  readonly sinceSave: number;
  /** Mean fps over the last second (see {@link FpsAverage}). */
  readonly fps: number;
}

/** The status bar text for one frame. */
export function statusText(source: EditorStatusSource, input: StatusInput): StatusText {
  const connection = source.connection();
  const jobs = source.jobs().filter((job) => job.pending > 0);
  const pending = jobs.reduce((sum, job) => sum + job.pending, 0);
  const quality = source.quality();
  return {
    selection: input.selected === 0
      ? "Nothing selected"
      : `${input.selected} ${input.selected === 1 ? "Entity" : "Entities"} selected`,
    snap: input.snap ? `Snap ${input.snapScale}×` : "Snap off",
    quality: input.qualityPreview === null
      ? `Quality ${quality}`
      : `Quality ${input.qualityPreview} (preview)`,
    fps: `${Math.round(input.fps)} fps`,
    connection: connection.state === "online" && connection.rttMs !== undefined
      ? `Online · ${Math.round(connection.rttMs)} ms`
      : connection.state === "online"
      ? "Online"
      : connection.state === "connecting"
      ? "Connecting…"
      : "Offline",
    unsaved: input.sinceSave === 0 ? "Saved" : `Unsaved changes (${input.sinceSave})`,
    jobs: pending === 0
      ? "No background jobs"
      : `${pending} background ${pending === 1 ? "job" : "jobs"}`,
    jobsDetail: jobs.map((job) => `${job.name}: ${job.pending}`).join("\n"),
  };
}

/** TUNED (M22 §8.2): the fps averaging window. */
export const FPS_WINDOW_MS = 1000;

/** The mean of fps samples over the last {@link FPS_WINDOW_MS}. */
export class FpsAverage {
  readonly #samples: { readonly at: number; readonly fps: number }[] = [];

  /** Adds a sample taken at `now` (ms) and returns the mean over the window. */
  add(fps: number, now: number): number {
    if (Number.isFinite(fps)) this.#samples.push({ at: now, fps });
    while (this.#samples.length > 0 && this.#samples[0].at < now - FPS_WINDOW_MS) {
      this.#samples.shift();
    }
    if (this.#samples.length === 0) return 0;
    return this.#samples.reduce((sum, sample) => sum + sample.fps, 0) / this.#samples.length;
  }
}
