/**
 * The `signals` Resource (M16 contract §7): the named booleans of the current Level, cleared when
 * a Level loads and evaluated once per Tick by `kitSignals.evaluate`. A change emits
 * `signalChanged`; names follow `FLAG_NAME_PATTERN` (TAE9038). Reading and re-setting an
 * unchanged Signal allocate nothing (PERF-05).
 *
 * @module
 */

import { defineResource, type World } from "@toyart/core";
import { isFlagName } from "../flags/flag_names.ts";
import { kitErrors } from "../kit_errors.ts";

/** Resource "signals": the Signals of the current Level. */
export interface Signals {
  /** The Signal's value; false for a name nothing drove yet. */
  get(name: string): boolean;
  /** Sets a Signal (Tick phases only); emits signalChanged when the value changes. TAE9038 for a bad name. */
  set(name: string, on: boolean): void;
  /** Increments whenever a Signal changes. */
  readonly version: number;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    /** M16 §7: the Signals of the current Level. */
    signals: Signals;
  }
}

/** The implementation behind the Resource (kit-internal members: `clear`, `driven`). */
export class SignalsState implements Signals {
  readonly #world: World;
  readonly #values = new Map<string, boolean>();
  /** Names a source or `set` drove since the Level loaded (TAE9033 checks). */
  readonly driven = new Set<string>();
  #version = 0;

  constructor(world: World) {
    this.#world = world;
  }

  get version(): number {
    return this.#version;
  }

  get(name: string): boolean {
    return this.#values.get(name) === true;
  }

  set(name: string, on: boolean): void {
    const value = on === true;
    const previous = this.#values.get(name);
    if (previous === value) return;
    if (previous === undefined) {
      if (!isFlagName(name)) {
        throw kitErrors.invalidFlagName({ name: String(name), kind: "Signal" });
      }
      this.driven.add(name);
      this.#values.set(name, value);
      if (!value) return; // a new Signal starts off: no change to report
    } else {
      this.#values.set(name, value);
    }
    this.#version++;
    this.#world.events.emit("signalChanged", { name, on: value });
  }

  /** Forgets every Signal (a Level load); emits nothing. */
  clear(): void {
    if (this.#values.size === 0 && this.driven.size === 0) return;
    this.#values.clear();
    this.driven.clear();
    this.#version++;
  }
}

/** Resource "signals" (registered by the kit's signals Plugin). */
export const SignalsResource = defineResource("signals", {
  doc:
    "The Signals (named booleans) of the current Level: set by switches, pressure plates, timers and gates, read by movers and Spawners.",
  create: (world): Signals => new SignalsState(world),
});

/** The implementation of `world`'s `signals` Resource. */
export function signalsStateOf(world: World): SignalsState {
  return world.resource("signals") as SignalsState;
}
