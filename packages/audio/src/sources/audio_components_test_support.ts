/**
 * Test stand-ins of the `reverbZone`, `ambienceZone` and `impactSound` Components (M14 contract
 * §10–§12) so the sound sources test against a real World without the package's Component
 * definitions. Tests only; no type map augmentation (spawn data goes through {@link spawnRaw}).
 *
 * @module
 */

import {
  createSimulation,
  defineComponent,
  definePlugin,
  type Entity,
  field,
  type Simulation,
  type World,
} from "@toyart/core";

const ReverbZone = defineComponent("reverbZone", {
  doc: "Test stand-in.",
  fields: {
    shape: field.enum(["box", "sphere"], { default: "box" }),
    size: field.vec3({ default: { x: 8, y: 4, z: 8 } }),
    falloff: field.number({ default: 1, min: 0 }),
    preset: field.enum(["toyBox", "room", "cave"], { default: "room" }),
    wet: field.number({ default: -1, min: -1, max: 1 }),
    lowpassHz: field.number({ default: 0, min: 0, max: 22000 }),
    priority: field.integer({ default: 0, min: 0, max: 99 }),
  },
});

const AmbienceZone = defineComponent("ambienceZone", {
  doc: "Test stand-in.",
  fields: {
    shape: field.enum(["box", "sphere"], { default: "box" }),
    size: field.vec3({ default: { x: 20, y: 8, z: 20 } }),
    falloff: field.number({ default: 3, min: 0 }),
    bed: field.string({ maxLength: 128 }),
    bedVolumeDb: field.number({ default: 0 }),
    emitters: field.list(
      field.object({
        sound: field.string({ maxLength: 128 }),
        minIntervalS: field.number({ default: 4 }),
        maxIntervalS: field.number({ default: 12 }),
        volumeDb: field.number({ default: -6 }),
        volumeJitterDb: field.number({ default: 3 }),
        minDistance: field.number({ default: 4 }),
        maxDistance: field.number({ default: 12 }),
      }),
      { maxLength: 8 },
    ),
  },
});

const ImpactSound = defineComponent("impactSound", {
  doc: "Test stand-in.",
  fields: {
    surface: field.enum(
      ["auto", "felt", "wood", "plastic", "ceramic", "paper", "gelWater", "metal"],
      { default: "auto" },
    ),
    sound: field.string({ maxLength: 128 }),
    minForce: field.number({ default: 2, min: 0 }),
    maxForce: field.number({ default: 80, min: 0.1 }),
    volumeDb: field.number({ default: 0 }),
    cooldownMs: field.number({ default: 90, min: 0 }),
  },
});

/** A Simulation with the three stand-in Components registered. */
export function createAudioTestSimulation(): Simulation {
  return createSimulation({
    plugins: [
      definePlugin({
        name: "audioTestComponents",
        doc: "Stand-ins of the audio zone and impact Components.",
        components: [ReverbZone, AmbienceZone, ImpactSound],
      }),
    ],
  });
}

/** Spawns an Entity from data that names Components the type map does not know. */
export function spawnRaw(world: World, data: Record<string, unknown>): Entity {
  return world.spawn(data as never) as Entity;
}
