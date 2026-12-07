/**
 * System `kitSignals.evaluate` (M16 contract §7; postTick after `physicsWriteback`, where this
 * Tick's trigger events are readable), once per Tick in this order:
 *
 * 1. A new Level clears `signals` and the runtime state (values come from the sources again).
 * 2. Pressure plates: who overlaps each plate, from `triggerEntered`/`triggerExited` of Entities
 *    on the plate's `layers` (Remote Copies included); on while at least `minCount` do.
 * 3. Switches: `interacted` flips (§7, `signal_switch.ts`), then `signalSwitch.on`.
 * 4. Timers: `delay` turns `output` on once `input` was on for `delayS`; `pulse` turns it on for
 *    `periodS`, `delayS` after `input` turned on; `repeat` alternates on and off every `periodS`
 *    while `input` is on, starting `delayS` after it turned on. Off whenever `input` is off.
 * 5. Gates, in Entity order, one pass: `and`, `or`, `xor` (an odd number on) over `inputs`; `not`
 *    is on while every input is off. A gate reading a later gate's output sees last Tick's value.
 *
 * Steady state (no trigger or interaction events) allocates nothing.
 *
 * @module
 */

import { defineSystem, type Entity, type EntityId, type TickTime, type World } from "@toyart/core";
import { stageTicks } from "../checkpoints/respawn_state.ts";
import { liveEntity } from "../combat/optional_events.ts";
import { type SignalsState, signalsStateOf } from "./signals_resource.ts";
import { resetSignalsRuntime, type SignalsRuntime, signalsRuntimeOf } from "./signals_state.ts";
import { updateSwitches } from "./signal_switch.ts";
import { levelLoadOf } from "../level_load.ts";

/** System `kitSignals.evaluate`. */
export const evaluateSignalsSystem = defineSystem({
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered", "triggerExited"],
  queries: {
    plates: { with: ["pressurePlate"] },
    switches: { with: ["signalSwitch"] },
    timers: { with: ["signalTimer"] },
    gates: { with: ["signalGate"] },
  },
  doc:
    "Evaluates the Signals once per Tick: pressure plates, switches, timers, then gates (one pass in Entity order); a change emits signalChanged.",
  run(world, ctx) {
    const signals = signalsStateOf(world);
    const runtime = signalsRuntimeOf(world);
    checkLevel(world, signals, runtime);
    trackPlates(world, runtime, ctx.events.read("triggerEntered"), true);
    trackPlates(world, runtime, ctx.events.read("triggerExited"), false);
    updateSwitches(world, runtime, ctx.time);
    const plates = ctx.queries.plates.entities;
    for (let i = 0; i < plates.length; i++) {
      const plate = plates[i].pressurePlate;
      if (plate.signal === "") continue;
      const count = runtime.plates.get(plates[i].id)?.size ?? 0;
      signals.set(plate.signal, count >= plate.minCount);
    }
    const switches = ctx.queries.switches.entities;
    for (let i = 0; i < switches.length; i++) {
      const data = switches[i].signalSwitch;
      if (data.signal !== "") signals.set(data.signal, data.on);
    }
    const timers = ctx.queries.timers.entities;
    for (let i = 0; i < timers.length; i++) evaluateTimer(timers[i], signals, runtime, ctx.time);
    const gates = ctx.queries.gates.entities;
    for (let i = 0; i < gates.length; i++) {
      const gate = gates[i].signalGate;
      if (gate.output !== "") signals.set(gate.output, gateValue(gate, signals));
    }
  },
});

/**
 * Clears Signals and runtime state when a Level load started since the last check (a reload of
 * the same Level included). `kitSignals.movers` calls it first, so closed positions it records
 * for the new Level are never cleared afterwards.
 */
export function checkLevel(world: World, signals: SignalsState, runtime: SignalsRuntime): void {
  const load = levelLoadOf(world);
  if (load === runtime.levelLoad) return;
  runtime.levelLoad = load;
  signals.clear();
  resetSignalsRuntime(runtime);
}

/** Adds (entered) or removes (exited) overlapping Entities of each plate. */
function trackPlates(
  world: World,
  runtime: SignalsRuntime,
  events: readonly { trigger: EntityId | null; other: EntityId | null }[],
  entered: boolean,
): void {
  for (let i = 0; i < events.length; i++) {
    const { trigger, other } = events[i];
    if (trigger === null || other === null) continue;
    if (!entered) {
      runtime.plates.get(trigger)?.delete(other);
      continue;
    }
    const plate = liveEntity(world, trigger)?.pressurePlate;
    const layer = layerOf(liveEntity(world, other));
    if (plate === undefined || layer === undefined || !plate.layers.includes(layer)) continue;
    let members = runtime.plates.get(trigger);
    if (members === undefined) {
      members = new Set();
      runtime.plates.set(trigger, members);
    }
    members.add(other);
  }
}

/** The Collision Layer of an Entity: its collider's, else its Character Controller's. */
function layerOf(entity: Entity | undefined): string | undefined {
  return entity?.collider?.layer ?? entity?.characterController?.layer;
}

function evaluateTimer(
  entity: Entity & { signalTimer: NonNullable<Entity["signalTimer"]> },
  signals: SignalsState,
  runtime: SignalsRuntime,
  time: TickTime,
): void {
  const data = entity.signalTimer;
  let state = runtime.timers.get(entity.id);
  if (state === undefined) {
    state = { input: false, risenTick: -1 };
    runtime.timers.set(entity.id, state);
  }
  const input = data.input !== "" && signals.get(data.input);
  if (input && !state.input) state.risenTick = time.tick;
  state.input = input;
  if (data.output === "") return;
  if (!input) {
    signals.set(data.output, false);
    return;
  }
  const since = time.tick - state.risenTick - stageTicks(data.delayS, time.fixedDelta);
  const period = Math.max(1, stageTicks(data.periodS, time.fixedDelta));
  let on: boolean;
  if (data.mode === "delay") on = since >= 0;
  else if (data.mode === "pulse") on = since >= 0 && since < period;
  else on = since >= 0 && Math.floor(since / period) % 2 === 0;
  signals.set(data.output, on);
}

function gateValue(
  gate: { readonly inputs: readonly string[]; readonly op: string },
  signals: SignalsState,
): boolean {
  let count = 0;
  for (let i = 0; i < gate.inputs.length; i++) if (signals.get(gate.inputs[i])) count++;
  switch (gate.op) {
    case "and":
      return gate.inputs.length > 0 && count === gate.inputs.length;
    case "or":
      return count > 0;
    case "xor":
      return count % 2 === 1;
    default: // "not"
      return count === 0;
  }
}
