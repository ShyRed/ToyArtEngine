/**
 * Test support for the sound sources: a Simulation with the audio Components (M14 contract
 * §7.1, §10–§12) registered, and a spawn helper for loosely typed test data. Tests only.
 *
 * @module
 */

import {
  createSimulation,
  definePlugin,
  type Entity,
  type Simulation,
  type World,
} from "@toyart/core";
import { AUDIO_COMPONENTS } from "../components/audio_components.ts";

/** A Simulation with the five audio Components registered. */
export function createAudioTestSimulation(): Simulation {
  return createSimulation({
    plugins: [
      definePlugin({
        name: "audioTestComponents",
        doc: "The audio Components, for sound source tests.",
        components: AUDIO_COMPONENTS,
      }),
    ],
  });
}

/** Spawns an Entity from partial test data (Component defaults fill the rest). */
export function spawnRaw(world: World, data: Record<string, unknown>): Entity {
  return world.spawn(data as never) as Entity;
}
