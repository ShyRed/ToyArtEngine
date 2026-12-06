/**
 * NPC state machine rules (M16 contract §9): checking an `npcBrain` against its states (TAE9034)
 * and evaluating one transition's condition. Pure and allocation-free.
 *
 * @module
 */

import type { ComponentTypes } from "@toyart/core";

/** The `npcBrain` Component's data. */
export type NpcBrainData = ComponentTypes["npcBrain"];
/** One state of an `npcBrain`. */
export type NpcStateData = NpcBrainData["states"][number];
/** One transition of an `npcBrain` state. */
export type NpcTransitionData = NpcStateData["transitions"][number];

/** What a transition condition can read this Tick. */
export interface TransitionInputs {
  /** Distance to the nearest Player Character (Infinity without one). */
  readonly playerDistance: number;
  /** Seconds since the current state was entered. */
  readonly secondsInState: number;
  /** True when a `damaged` event for this NPC arrived since the last Tick. */
  readonly damaged: boolean;
  /** True when the steering target is within the arrive radius. */
  readonly arrived: boolean;
  /** A Signal's value (false without the signals feature). */
  signal(name: string): boolean;
  /** A world Flag's value (0 without Flags). */
  flag(name: string): number;
}

/** The index of the state named `name`, or -1. */
export function stateIndex(brain: NpcBrainData, name: string): number {
  const states = brain.states;
  for (let i = 0; i < states.length; i++) if (states[i].name === name) return i;
  return -1;
}

/**
 * The first name `initial` or a transition's `to` uses that is not a state, with where it is used
 * ("initial", "states[1].transitions[0].to"); null when the brain is consistent.
 */
export function unknownStateOf(
  brain: NpcBrainData,
): { readonly state: string; readonly site: string } | null {
  if (stateIndex(brain, brain.initial) < 0) return { state: brain.initial, site: "initial" };
  for (let s = 0; s < brain.states.length; s++) {
    const transitions = brain.states[s].transitions;
    for (let t = 0; t < transitions.length; t++) {
      if (stateIndex(brain, transitions[t].to) < 0) {
        return { state: transitions[t].to, site: `states[${s}].transitions[${t}].to` };
      }
    }
  }
  return null;
}

/** True when the transition's condition holds. */
export function transitionHolds(transition: NpcTransitionData, inputs: TransitionInputs): boolean {
  switch (transition.when) {
    case "playerWithin":
      return inputs.playerDistance <= transition.value;
    case "playerBeyond":
      return inputs.playerDistance > transition.value;
    case "afterSeconds":
      return inputs.secondsInState >= transition.value;
    case "signal":
      return inputs.signal(transition.name);
    case "damaged":
      return inputs.damaged;
    case "arrived":
      return inputs.arrived;
    case "flag":
      return inputs.flag(transition.name) === transition.value;
  }
}

/** The first transition of `state` whose condition holds (in order), or null. */
export function firstTransition(
  state: NpcStateData,
  inputs: TransitionInputs,
): NpcTransitionData | null {
  const transitions = state.transitions;
  for (let i = 0; i < transitions.length; i++) {
    if (transitionHolds(transitions[i], inputs)) return transitions[i];
  }
  return null;
}
