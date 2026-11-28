/**
 * Engine glue `engine.feelTriggers` (M03 contract §12.4): turns `characterLanded` and
 * `characterJumped` into `squash(world, e, "land" | "jump", intensity)` for Entities with a `squash`
 * Component. The only engine glue file allowed to name a visual Component (U5).
 *
 * Landing intensity is `k = clamp((speed − minSpeed) / (fullSpeed − minSpeed), 0, 1)` with
 * `minSpeed` and `fullSpeed` read from the Tick-evaluated Style Vector
 * (`animation.squash.land.*`), so a style blend or transition moves them deterministically; a
 * landing with `k = 0` squashes nothing. Every jump kind squashes with intensity 1.
 *
 * Allocation-free per Tick (PERF-05 gate `feel_triggers_alloc_test.ts`): the channel offsets are
 * resolved once at module load and the events are read through the bus's reused arrays.
 *
 * @module
 */

import { clamp, defineSystem, type Entity, type EntityId, type World } from "@toyart/core";
import { squash } from "@toyart/animation";
import { styleChannel } from "@toyart/style";
import "@toyart/physics"; // registers the characterLanded / characterJumped payload types

/** Style Vector offset of `animation.squash.land.minSpeed` (m/s). */
const LAND_MIN_SPEED = styleChannel("animation.squash.land.minSpeed");
/** Style Vector offset of `animation.squash.land.fullSpeed` (m/s). */
const LAND_FULL_SPEED = styleChannel("animation.squash.land.fullSpeed");

/**
 * Landing intensity of a downward `speed` (m/s): 0 at or below `minSpeed`, 1 at or above
 * `fullSpeed`, linear in between. A degenerate range (fullSpeed ≤ minSpeed) is a step at
 * `fullSpeed`.
 */
export function landingSquashIntensity(speed: number, minSpeed: number, fullSpeed: number): number {
  const span = fullSpeed - minSpeed;
  if (!(span > 0)) return speed >= fullSpeed ? 1 : 0;
  return clamp((speed - minSpeed) / span, 0, 1);
}

/** The Entity when it is alive and carries a `squash` Component, else undefined. */
function squashable(world: World, id: EntityId | null): Entity | undefined {
  if (id === null) return undefined;
  const entity = world.get(id);
  return entity?.squash === undefined ? undefined : entity;
}

/** System `engine.feelTriggers`. */
export const feelTriggersSystem = defineSystem({
  phase: "postTick",
  doc: "Landing and jumping Character Controllers squash Entities that have a squash Component.",
  after: ["physicsWriteback"],
  before: ["style.evaluate"],
  reads: ["characterLanded", "characterJumped"],
  run(world, ctx) {
    const vector = world.resource("style").vector;
    const minSpeed = vector[LAND_MIN_SPEED];
    const fullSpeed = vector[LAND_FULL_SPEED];
    const landed = ctx.events.read("characterLanded");
    const jumped = ctx.events.read("characterJumped");
    // One loop and one `squash` call site for landings, then jumps: a second call site keeps V8
    // from inlining `squash`, and a fractional intensity passed to a call that is not inlined is
    // boxed (an allocation per landing). A jump counts as a landing at full speed (intensity 1).
    const landings = landed.length;
    const total = landings + jumped.length;
    for (let index = 0; index < total; index++) {
      const isLanding = index < landings;
      const id = isLanding ? landed[index].entity : jumped[index - landings].entity;
      const entity = squashable(world, id);
      if (entity === undefined) continue;
      const speed = isLanding ? landed[index].speed : fullSpeed;
      const intensity = landingSquashIntensity(speed, minSpeed, fullSpeed);
      if (intensity > 0) squash(world, entity, isLanding ? "land" : "jump", intensity);
    }
  },
});
