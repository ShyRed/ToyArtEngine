/**
 * One Terrain brush stroke (EDT-10, M13 contract §16.1): from pointer down to the last pending
 * application after pointer up. The brush is sent through `EditorOpenWorldSeam.editTerrain` at
 * most every {@link TERRAIN_BRUSH_INTERVAL_MS} (10 per second, the server's edit quota): the press
 * applies at once, drag points in between are coalesced into one trailing application at the
 * latest point. Flatten's target is the height under the cursor when the stroke started.
 *
 * Failed brushes become Problems with the error's String Table text; a brush outside a Room shows
 * TAE9613 in the panel instead.
 *
 * @module
 */

import { isToyArtError, type Vec3 } from "@toyart/core";
import { editorErrors } from "../editor_errors.ts";
import type { EditorOpenWorldSeam, TerrainEditResult } from "../open_world_seam.ts";
import {
  brushInput,
  clearBrushProblems,
  reportBrushProblem,
  type TerrainBrushState,
} from "./terrain_brush_state.ts";

/** TUNED with the server quota (`OpenWorld:EditsPerSecond`, 10): the least time between brushes, ms. */
export const TERRAIN_BRUSH_INTERVAL_MS = 100;

/** The code of a Game Action sent without a realtime connection (M10). */
const OFFLINE_CODE = "TAE8111";

/** Time and timers of a stroke (injected by tests). */
export interface StrokeClock {
  /** Milliseconds, monotonic. */
  now(): number;
  /** Runs `run` after `ms`; returns the cancel function. */
  schedule(run: () => void, ms: number): () => void;
}

/** The browser's clock. */
export const BROWSER_STROKE_CLOCK: StrokeClock = {
  now: () => performance.now(),
  schedule(run, ms) {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

/** A stroke in progress. */
export interface TerrainStroke {
  /** The pointer moved to the terrain point `point` (applied now or coalesced). */
  move(point: Readonly<Vec3>): void;
  /** The pointer was released; a pending point is still applied when its time comes. */
  end(): void;
  /** Drops a pending application (the tool was switched off). */
  cancel(): void;
  /** The flatten target, m. */
  readonly target: number;
  /** Brushes this stroke sent so far. */
  readonly sent: number;
  /** Resolves when every brush this stroke sent has answered (tests). */
  settled(): Promise<void>;
}

/** What a stroke needs. */
export interface TerrainStrokeOptions {
  readonly seam: EditorOpenWorldSeam;
  readonly state: TerrainBrushState;
  /** The terrain point under the cursor at pointer down. */
  readonly start: Readonly<Vec3>;
  readonly clock?: StrokeClock;
}

/** Starts a stroke at `options.start` and applies the brush there at once. */
export function beginTerrainStroke(options: TerrainStrokeOptions): TerrainStroke {
  const { seam, state, start } = options;
  const clock = options.clock ?? BROWSER_STROKE_CLOCK;
  const target = seam.heightAt(start.x, start.z) ?? start.y;
  const inFlight: Promise<void>[] = [];
  let last = -Infinity;
  let pending: Readonly<Vec3> | null = null;
  let cancelTimer: (() => void) | null = null;
  let ended = false;
  let sent = 0;

  const apply = (point: Readonly<Vec3>) => {
    last = clock.now();
    sent++;
    state.applied.value = state.applied.peek() + 1;
    let request: Promise<TerrainEditResult>;
    try {
      request = seam.editTerrain(brushInput(state, point, target));
    } catch (error) {
      request = Promise.reject(error);
    }
    inFlight.push(request.then(
      (result) => handleResult(state, result),
      (error) => handleFailure(state, error),
    ));
  };
  const flush = () => {
    cancelTimer = null;
    if (pending === null) return;
    const point = pending;
    pending = null;
    apply(point);
  };

  apply(start);
  return {
    target,
    get sent() {
      return sent;
    },
    move(point) {
      if (ended) return;
      pending = { x: point.x, y: point.y, z: point.z };
      const wait = last + TERRAIN_BRUSH_INTERVAL_MS - clock.now();
      if (wait <= 0) {
        cancelTimer?.();
        flush();
      } else if (cancelTimer === null) {
        cancelTimer = clock.schedule(flush, wait);
      }
    },
    end() {
      ended = true;
    },
    cancel() {
      ended = true;
      pending = null;
      cancelTimer?.();
      cancelTimer = null;
    },
    async settled() {
      await Promise.all(inFlight);
    },
  };
}

/** Shows a refused brush as a Problem, or TAE9613 when the Game is not in a Room. */
function handleResult(state: TerrainBrushState, result: TerrainEditResult): void {
  if (result.ok) {
    clearBrushProblems(state);
    state.notice.value = null;
    return;
  }
  if (result.code === OFFLINE_CODE) {
    showUnavailable(state, "the Game is not in a Room");
    return;
  }
  if (result.code === "") {
    // Not a Game error (the seam could not send the brush): the brush is unavailable here.
    showUnavailable(
      state,
      result.text !== undefined && result.text !== "" ? result.text : "the brush failed",
    );
    return;
  }
  const text = result.text !== undefined && result.text !== ""
    ? result.text
    : result.key !== ""
    ? result.key
    : result.code;
  reportBrushProblem(state, result.code, text);
}

/** A brush that threw: offline → TAE9613, a ToyArtError → its Problem, anything else → TAE9613. */
function handleFailure(state: TerrainBrushState, error: unknown): void {
  if (isToyArtError(error)) {
    if (error.code === OFFLINE_CODE) showUnavailable(state, "the Game is not in a Room");
    else reportBrushProblem(state, error.code, firstLine(error.message));
    return;
  }
  showUnavailable(state, error instanceof Error ? error.message : String(error));
}

/** Sets the panel's TAE9613 notice (once: a later reason does not replace it). */
export function showUnavailable(state: TerrainBrushState, reason: string): void {
  if (state.notice.peek() !== null) return;
  state.notice.value = firstLine(editorErrors.terrainEditingUnavailable({ reason }).message);
}

/** The first line of an error message ("TAE9613 Terrain editing unavailable: ..."). */
function firstLine(message: string): string {
  return message.split("\n", 1)[0];
}
