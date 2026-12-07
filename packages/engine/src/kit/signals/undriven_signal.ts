/**
 * TAE9033 (M16 contract §7, §22): a Signal reader (`signalMover`, `spawner`) whose Signal no source
 * drove since the reader was first seen logs a warning once per Signal name. The first sighting
 * only records the reader, so the sources get one evaluation first. Allocation-free once warned.
 *
 * @module
 */

import { type EntityId, getLogger, type World } from "@toyart/core";
import { describeEntity } from "../combat/apply_damage.ts";
import { kitErrors } from "../kit_errors.ts";
import type { Signals } from "./signals_resource.ts";
import { signalsRuntimeOf } from "./signals_state.ts";

const log = getLogger("engine");

const NOTHING_DRIVEN: ReadonlySet<string> = new Set();

/**
 * Logs TAE9033 once per name when `reader` reads `signal` and nothing drove it. `signals` is the
 * World's `signals` Resource, or null or undefined when the signals feature is not installed (then nothing
 * can drive a Signal, so every named Signal warns).
 */
export function warnIfSignalUndriven(
  world: World,
  reader: EntityId,
  signal: string,
  signals: Signals | null | undefined,
): void {
  if (signal === "") return;
  const driven = signals == null
    ? NOTHING_DRIVEN
    : (signals as Signals & { readonly driven: ReadonlySet<string> }).driven;
  const runtime = signalsRuntimeOf(world);
  if (driven.has(signal) || runtime.warned.has(signal)) return;
  if (!runtime.readersSeen.has(reader)) {
    runtime.readersSeen.add(reader); // give the sources one evaluation first
    return;
  }
  runtime.warned.add(signal);
  log.warn(kitErrors.unknownSignalSource({ signal, entity: describeEntity(world, reader) }));
}
