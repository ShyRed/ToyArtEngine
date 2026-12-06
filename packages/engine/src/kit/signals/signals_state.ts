/**
 * Per-World runtime state of the kit's Signals (M16 contract §7) that is not Component data: who
 * stands on each pressure plate, momentary switch end Ticks, timer edges, mover closed positions,
 * switch flips waiting for an ownership answer, and the Level the Signals belong to. Kept outside
 * the World in a WeakMap, so one Plugin object can serve several Games.
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";
import { OptionalEventReader } from "../combat/optional_events.ts";

/** Runtime state of one `signalTimer`. */
export interface TimerState {
  /** The input's value last Tick. */
  input: boolean;
  /** The Tick the input last turned on (-1: never). */
  risenTick: number;
}

/** The Signals runtime of one World. */
export interface SignalsRuntime {
  /** Pressure plate → the Entities on its layers overlapping it now. */
  readonly plates: Map<EntityId, Set<EntityId>>;
  /** Momentary switch → the Tick it turns off. */
  readonly momentaryEnds: Map<EntityId, number>;
  readonly timers: Map<EntityId, TimerState>;
  /** Signal mover → its closed (authored) position. */
  readonly closed: Map<EntityId, Vec3>;
  /** Switches whose ownership request was granted; flipped at the next evaluation. */
  readonly grantedFlips: EntityId[];
  /** Switches with an ownership request in flight. */
  readonly requested: Set<EntityId>;
  /** Signal names already warned about with TAE9033. */
  readonly warned: Set<string>;
  /** Signal readers (movers, Spawners) seen once (TAE9033 waits one evaluation, so sources had a chance to drive). */
  readonly readersSeen: Set<EntityId>;
  /** `interacted` (registered by the interaction feature, when installed). */
  readonly interacted: OptionalEventReader<"interacted">;
  /** The Level the Signals belong to: `level.current` and `level.document` at the last check. */
  levelName: string | null;
  levelDocument: unknown;
}

const runtimes = new WeakMap<World, SignalsRuntime>();

/** The Signals runtime of `world`, created on first use. */
export function signalsRuntimeOf(world: World): SignalsRuntime {
  let runtime = runtimes.get(world);
  if (runtime === undefined) {
    runtime = {
      plates: new Map(),
      momentaryEnds: new Map(),
      timers: new Map(),
      closed: new Map(),
      grantedFlips: [],
      requested: new Set(),
      warned: new Set(),
      readersSeen: new Set(),
      interacted: new OptionalEventReader("interacted"),
      levelName: null,
      levelDocument: null,
    };
    runtimes.set(world, runtime);
  }
  return runtime;
}

/** Forgets everything that belongs to the previous Level. */
export function resetSignalsRuntime(runtime: SignalsRuntime): void {
  runtime.plates.clear();
  runtime.momentaryEnds.clear();
  runtime.timers.clear();
  runtime.closed.clear();
  runtime.grantedFlips.length = 0;
  runtime.requested.clear();
  runtime.readersSeen.clear();
}

/** Disposes the readers and forgets the runtime (Plugin teardown). */
export function disposeSignalsRuntime(world: World): void {
  runtimes.get(world)?.interacted.dispose();
  runtimes.delete(world);
}
