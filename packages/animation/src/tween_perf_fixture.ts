/**
 * Shared fixture of the PERF-05 tween bench and allocation gate: a Simulation with 1,000 running
 * tweens (not exported by mod.ts).
 *
 * @module
 */

import { createSimulation, type Simulation } from "@toyart/core";
import { animationPlugin } from "./animation_plugin.ts";
import type { EaseName } from "./easing.ts";
import { tween } from "./tween.ts";

/**
 * 250 Entities x 4 tweens: several paths, eases, yoyo and forever, all long enough never to finish.
 * Every tween starts on the first step.
 */
export function simulationWith1000Tweens(): Simulation {
  const sim = createSimulation({ plugins: [animationPlugin] });
  const eases: EaseName[] = ["linear", "easeInOutSine", "easeOutBack", "springy"];
  for (let i = 0; i < 250; i++) {
    const entity = sim.world.spawn({ transform: { position: { x: i, y: 0, z: 0 } } });
    const ease = eases[i % eases.length];
    tween(sim.world, entity, "transform.position.x", { by: 5, duration: 1e6, ease });
    tween(sim.world, entity, "transform.position.y", { to: 1, duration: 0.5, repeat: -1, ease });
    tween(sim.world, entity, "transform.position.z", {
      from: 0,
      to: 2,
      duration: 0.7,
      yoyo: true,
      repeat: -1,
      ease,
    });
    tween(sim.world, entity, "transform.scale.y", { to: 1.04, duration: 1e6, ease });
  }
  return sim;
}
