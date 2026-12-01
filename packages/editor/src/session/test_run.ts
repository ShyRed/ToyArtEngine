/**
 * Test Runs (EDT-02, M08 §4.2): play from the Edit State. `start` dumps the Edit State, places
 * `atSpawnPoint` Entities for "play from here", despawns `persistence.editorOnly` Entities (they
 * never exist at runtime) and Remote Copies (derived from the Room, never part of the dump), makes
 * networked Level Entities local again, runs the Level Script and releases the editor hold; it is all or
 * nothing: a Level Script that throws restores the Edit State. `stop` holds Ticks again, puts the
 * Edit State's Level back when gameplay switched Levels, and restores the dump exactly (E4). A
 * paused Test Run uses `time.pause()` so Step works (holds stop Ticks, `step()` ignores them).
 *
 * @module
 */

import { computed, type ReadonlySignal, signal } from "@preact/signals";
import type { Entity, TimeControl, Vec3, World } from "@toyart/core";
import { makeNetworkedLocal } from "@toyart/net";
import { dumpWorld, type WorldDumpDocument } from "@toyart/world";
import { restoreWorldDump } from "@toyart/world";

/**
 * Despawns every Remote Copy (`netRemote` with no `uid` or no `networked`, M09 contract �10.3).
 * Copies are derived from the Room: an Edit State or a World dump never holds them (a dump would
 * drop their markers and restore them as plain Entities). Replication materializes them again at
 * its next Tick. Held or bound networked Level and Edit Layer Entities (M10 �12.3) are authored
 * content: they stay and become local again (`makeNetworkedLocal`: authored body kind, no
 * `netRemote` or `netEntity`), and replication holds and binds them again in a Test Run.
 */
export function despawnRemoteCopies(world: World): void {
  const marked = world.entities.filter((entity) => entity.netRemote !== undefined);
  if (marked.length === 0) return;
  for (const entity of marked) {
    if (isNetworkedLevelEntity(entity)) makeNetworkedLocal(world, entity);
    else world.despawn(entity);
  }
  world.flush();
}

/** An authored networked Entity: a Stable ID (`uid`) and `networked`. */
function isNetworkedLevelEntity(entity: Entity): boolean {
  const bag = entity as unknown as { readonly uid?: unknown; readonly networked?: unknown };
  return bag.uid !== undefined && bag.networked !== undefined;
}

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
  /**
   * Called by `start` before the Level Script runs: remembers the Edit State's Level. `stop` calls
   * the returned function before it restores the dump; it reloads the Edit State's Level (Level
   * Script not run) when gameplay switched Levels during the Test Run, and returns a promise when
   * that reload finishes later (Assets loading; the dump is restored again then), else null.
   */
  rememberLevel?(): () => Promise<void> | null;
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
  let restoreLevel: (() => Promise<void> | null) | null = null;
  const active = computed(() => dump.value !== null);

  return {
    active,
    paused,
    scale,
    startDump: dump,
    start(options) {
      if (dump.value !== null) return;
      const { world, time } = deps;
      despawnRemoteCopies(world);
      const snapshot = dumpWorld(world, { purpose: "dump" });
      if (options?.fromHere !== undefined) {
        const point = options.fromHere;
        for (const entity of world.query({ with: ["atSpawnPoint", "transform"] })) {
          entity.transform.position.x = point.x;
          entity.transform.position.y = point.y;
          entity.transform.position.z = point.z;
        }
      }
      const editorOnly = world.entities.filter((entity) =>
        (entity as { readonly persistence?: { readonly editorOnly?: boolean } }).persistence
          ?.editorOnly === true
      );
      for (const entity of editorOnly) world.despawn(entity);
      world.flush();
      const before = time.scale;
      time.setScale(scale.value);
      try {
        restoreLevel = deps.rememberLevel?.() ?? null;
        deps.runLevelScript();
      } catch (error) {
        // All or nothing: the Edit State and the time scale come back, no Test Run is active.
        restoreLevel = null;
        restoreWorldDump(world, snapshot);
        time.setScale(before);
        deps.restored?.();
        throw error;
      }
      scaleBefore = before;
      dump.value = snapshot;
      deps.leaveEdit();
    },
    stop() {
      const snapshot = dump.value;
      if (snapshot === null) return;
      const { world, time } = deps;
      deps.enterEdit();
      if (time.paused) time.resume();
      paused.value = false;
      const reloading = restoreLevel?.() ?? null;
      restoreLevel = null;
      restoreWorldDump(world, snapshot);
      time.setScale(scaleBefore);
      dump.value = null;
      deps.restored?.();
      void reloading?.then(() => {
        // The Level finished loading later: put the Edit State back over it once more.
        if (dump.value === null) {
          restoreWorldDump(world, snapshot);
          deps.restored?.();
        }
      });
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
