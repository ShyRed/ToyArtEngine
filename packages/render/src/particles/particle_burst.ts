/**
 * Particle bursts (REN-15, M03 contract §9.3): the visual event `particleBurst` and the
 * `emitParticles` helper gameplay calls. Registered in headless Games too (nothing draws there).
 *
 * @module
 */

import {
  defineEvent,
  didYouMean,
  type EventData,
  field,
  type Vec3,
  type World,
} from "@toyart/core";
import { renderErrors } from "../render_errors.ts";
import { PARTICLE_PRESET_NAMES, type ParticlePresetName } from "./particle_presets.ts";

/** Spawn one burst of a particle preset at a World Position (visual only). */
export const ParticleBurst = defineEvent("particleBurst", {
  doc: "Spawn one burst of a particle preset at a World Position (visual only).",
  fields: {
    preset: field.enum(PARTICLE_PRESET_NAMES),
    position: field.vec3({}),
    /** 0 = the preset's count range (seeded). Multiplied by vfx.countScale and the Quality multiplier. */
    count: field.integer({ default: 0, min: 0, max: 256 }),
    /** 0 = derived from the Tick and the event index. */
    seed: field.integer({ default: 0 }),
    /** The emitting Tick; particles are born at tick · fixedDelta, not at the Frame that reads the event. */
    tick: field.tick(),
  },
});

declare module "@toyart/core" {
  interface EventTypes {
    particleBurst: EventData<typeof ParticleBurst>;
  }
}

/**
 * Emit a particleBurst stamped with the World's current Tick (the `time` Resource), in any phase;
 * render.particles reads it in the next preRender. Unknown preset: TAE2012.
 */
export function emitParticles(
  world: World,
  preset: ParticlePresetName,
  position: Readonly<Vec3>,
  options?: { readonly count?: number; readonly seed?: number },
): void {
  if (!(PARTICLE_PRESET_NAMES as readonly string[]).includes(preset)) {
    throw renderErrors.unknownParticlePreset({
      preset: String(preset),
      candidates: didYouMean(String(preset), PARTICLE_PRESET_NAMES),
    });
  }
  world.events.emit("particleBurst", {
    preset,
    position: { x: position.x, y: position.y, z: position.z },
    count: options?.count ?? 0,
    seed: options?.seed ?? 0,
    tick: world.resource("time").tick,
  });
}
