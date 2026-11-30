/**
 * Test Runs (EDT-02, M08 §4.2): play from the Edit State. `start` dumps the Edit State, places
 * `atSpawnPoint` Entities for "play from here", runs the Level Script and releases the editor
 * hold; `stop` holds Ticks again and restores the dump exactly (E4). A paused Test Run uses
 * `time.pause()` so Step works (holds stop Ticks, `step()` ignores them).
 *
 * @module
 */

import { computed, type ReadonlySignal, signal } from "@preact/signals";
import type { TimeControl, Vec3, World } from "@toyart/core";
import { dumpWorld, type WorldDumpDocument } from "@toyart/world";
import { restoreWorldDump } from "./world_seams.ts";

/** The play controls of a Test Run. */
export interface TestRunControl {
  /** Active between start() and stop(). */
  readonly active: ReadonlySignal<boolean>;
  readonly paused: ReadonlySignal<boolean>;
  /** Time scale of the Test Run (0.1..4, default 1). */
  readonly scale: ReadonlySignal<number>;
  /**
   * Starts a Test Run from the Edit State: dumps it (`dumpWorld`, purpose "dump"), runs the Level
   * Script (`runLevelScript`, §13.3), releases the editor hold. With `fromHere`, Entities with
   * `atSpawnPoint` are placed at `fromHere` first (EDT-02 "play from here").
   */
  start(options?: { readonly fromHere?: Vec3 }): void;
  /** Stops it: holds Ticks and restores the dump (§4.4). */
  stop(): void;
  pause(): void;
  resume(): void;
  /** One Tick while paused. */
  step(): void;
  setScale(scale: number): void;
}

/** The time-scale choices of the play bar (§4.3). */
export const TEST_RUN_SCALES: readonly number[] = [0.1, 0.25, 0.5, 1, 2, 4];

/** What a Test Run needs from the session. */
export interface TestRunDeps {
  readonly world: World;
  readonly time: TimeControl;
  /** The Game's step (ignores holds). */
  step(ticks: number): void;
  /** Runs the Level Script of the Edit State once. */
  runLevelScript(): void;
  /** Releases the editor hold and the editor input context (Ticks run). */
  leaveEdit(): void;
  /** Takes the editor hold and input context again. */
  enterEdit(): void;
  /** Called after the Edit State was restored. */
  restored?(): void;
}

/** A Test Run control over `deps`. */
export function createTestRunControl(deps: TestRunDeps): TestRunControl & {
  /** The dump taken at start (tests compare it with the restored World). */
  readonly startDump: ReadonlySignal<WorldDumpDocument | null>;
} {
  const dump = signal<WorldDumpDocument | null>(null);
  const paused = signal(false);
  const scale = signal(1);
  let scaleBefore = 1;
  const active = computed(() => dump.value !== null);

  return {
    active,
    paused,
    scale,
    startDump: dump,
    start(options) {
      if (dump.value !== null) return;
      const { world, time } = deps;
      const snapshot = dumpWorld(world, { purpose: "dump" });
      if (options?.fromHere !== undefined) {
        const point = options.fromHere;
        for (const entity of world.query({ with: ["atSpawnPoint", "transform"] })) {
          entity.transform.position.x = point.x;
          entity.transform.position.y = point.y;
          entity.transform.position.z = point.z;
        }
      }
      dump.value = snapshot;
      scaleBefore = time.scale;
      time.setScale(scale.value);
      deps.runLevelScript();
      deps.leaveEdit();
    },
    stop() {
      const snapshot = dump.value;
      if (snapshot === null) return;
      const { world, time } = deps;
      deps.enterEdit();
      if (time.paused) time.resume();
      paused.value = false;
      restoreWorldDump(world, snapshot);
      time.setScale(scaleBefore);
      dump.value = null;
      deps.restored?.();
    },
    pause() {
      if (dump.value === null || paused.value) return;
      deps.time.pause();
      paused.value = true;
    },
    resume() {
      if (!paused.value) return;
      deps.time.resume();
      paused.value = false;
    },
    step() {
      if (dump.value !== null && paused.value) deps.step(1);
    },
    setScale(value) {
      const clamped = Math.max(0.1, Math.min(4, value));
      scale.value = clamped;
      if (dump.value !== null) deps.time.setScale(clamped);
    },
  };
}
