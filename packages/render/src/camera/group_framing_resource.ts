/**
 * The `groupFraming` Resource (M20 contract §8.4, §12.3): the latest **Tick framing** of the Group
 * Camera. The engine's co-op glue (`engine.groupFraming`, postTick) computes `frameGroup` from the
 * Players' simulated positions and writes it here; the render rig smooths toward it every Frame.
 *
 * Registered by the render Plugin in headless and browser Games alike, with nothing published
 * (`tick` null): render then computes the framing from drawn positions itself. The value is one
 * mutable object for the life of the World, so publishing allocates nothing.
 *
 * @module
 */

import { defineResource, type Vec3 } from "@toyart/core";

/** The latest Tick framing of the Group Camera (`world.resource("groupFraming")`). */
export interface GroupFramingState {
  /** The Tick the framing was computed at; null while none is published (render frames by itself). */
  tick: number | null;
  /** The framed centre (simulated World Position): the weighted centre of the framed subset. */
  readonly centre: Vec3;
  /** The camera distance in metres (`GroupFraming.distance`). */
  distance: number;
  /** True when the targets need more than `maxDistance` (keep-in-frame applies). */
  atLimit: boolean;
}

/** The Resource definition `groupFraming` (registered by the render Plugin). */
export const GroupFramingResource = defineResource("groupFraming", {
  doc:
    "The Group Camera's latest Tick framing { tick, centre, distance, atLimit }, published by the engine's co-op glue; tick null = none (render frames from drawn positions).",
  create: (): GroupFramingState => ({
    tick: null,
    centre: { x: 0, y: 0, z: 0 },
    distance: 0,
    atLimit: false,
  }),
});

/** Copies a framing into the Resource and stamps it with `tick` (the engine glue's publish step). */
export function publishGroupFraming(
  state: GroupFramingState,
  tick: number,
  framing: {
    readonly centre: Readonly<Vec3>;
    readonly distance: number;
    readonly atLimit: boolean;
  },
): void {
  state.tick = tick;
  state.centre.x = framing.centre.x;
  state.centre.y = framing.centre.y;
  state.centre.z = framing.centre.z;
  state.distance = framing.distance;
  state.atLimit = framing.atLimit;
}

/** Withdraws the published framing (render falls back to its own framing). */
export function clearGroupFraming(state: GroupFramingState): void {
  state.tick = null;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    /** The Group Camera's latest Tick framing (M20 §8.4). */
    groupFraming: GroupFramingState;
  }
}
