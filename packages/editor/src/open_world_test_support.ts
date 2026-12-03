/**
 * Test support for the Open World editor tests (not shipped API, not exported): a fake
 * {@link EditorOpenWorldSeam} with a height function, recorded brushes and teleports, scripted
 * answers, and a manual {@link StrokeClock}.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type {
  EditorChunkInfo,
  EditorOpenWorldSeam,
  TerrainBrushInput,
  TerrainEditResult,
} from "./open_world_seam.ts";
import type { StrokeClock } from "./terrain_brush/terrain_stroke.ts";

/** A fake seam plus what it recorded. */
export interface FakeOpenWorldSeam extends EditorOpenWorldSeam {
  readonly brushes: TerrainBrushInput[];
  readonly teleports: Vec3[];
  /** The next answers of editTerrain (default: ok). */
  readonly answers: (TerrainEditResult | Error)[];
  /** The Chunks `chunks()` returns. */
  chunkList: EditorChunkInfo[];
  /** Calls every onChange listener. */
  emitChange(): void;
}

/** A fake seam over `height` (flat 5 m by default), active, world "world-1". */
export function fakeOpenWorldSeam(
  options: {
    readonly height?: (x: number, z: number) => number | null;
    readonly active?: boolean;
    readonly worldId?: string;
    readonly materials?: readonly string[];
  } = {},
): FakeOpenWorldSeam {
  const height = options.height ?? (() => 5);
  const listeners = new Set<() => void>();
  const seam: FakeOpenWorldSeam = {
    active: options.active ?? true,
    worldId: options.worldId ?? "world-1",
    brushes: [],
    teleports: [],
    answers: [],
    chunkList: [],
    center: () => ({ x: 0, z: 0 }),
    chunks(out = []) {
      out.length = 0;
      out.push(...seam.chunkList);
      return out;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emitChange() {
      for (const listener of listeners) listener();
    },
    teleport(position) {
      seam.teleports.push({ ...position });
    },
    editTerrain(brush) {
      seam.brushes.push(brush);
      const answer = seam.answers.shift() ?? { ok: true, code: "", key: "" };
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
    heightAt: (x, z) => height(x, z),
    materialsAt: (x, z) => height(x, z) === null ? [] : options.materials ?? ["grass", "sand"],
  };
  return seam;
}

/** A clock tests advance by hand; scheduled runs fire in time order. */
export interface ManualClock extends StrokeClock {
  advance(ms: number): void;
}

/** A {@link ManualClock} starting at 1000 ms. */
export function manualClock(): ManualClock {
  let now = 1000;
  let timers: { at: number; run: () => void; cancelled: boolean }[] = [];
  return {
    now: () => now,
    schedule(run, ms) {
      const timer = { at: now + ms, run, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = timers.filter((timer) => !timer.cancelled && timer.at <= end)
          .sort((a, b) => a.at - b.at)[0];
        if (due === undefined) break;
        due.cancelled = true;
        now = due.at;
        due.run();
      }
      timers = timers.filter((timer) => !timer.cancelled);
      now = end;
    },
  };
}
