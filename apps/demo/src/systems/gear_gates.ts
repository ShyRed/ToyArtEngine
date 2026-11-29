/**
 * System `demo.gearGates` (M04 §14.7): a portal with a `gearGate` opens once the Player has
 * collected enough gears.
 *
 * The portal itself is the engine's `levelPortal` (it requests the target Level when the Player
 * enters its sensor). The demo only switches `levelPortal.enabled` from the `progress` Resource,
 * every Tick, so the rule also holds right after a Level load or a hot reload.
 *
 * @module
 */

import { defineSystem } from "@toyart/engine";

/**
 * tick: `levelPortal.enabled = progress.collected.size >= gearGate.gearsNeeded` on every Entity
 * with both Components. It runs before the portal System (postTick), so a portal opens in the Tick
 * of the gear that opens it.
 */
export const gearGates = defineSystem({
  doc: "Opens every gearGate portal once the Player has collected gearsNeeded gears in total.",
  phase: "tick",
  queries: { gates: { with: ["gearGate", "levelPortal"] } },
  run(world, { queries }) {
    const collected = world.resource("progress").collected.size;
    const gates = queries.gates.entities; // index loop: allocation-free
    for (let i = 0; i < gates.length; i++) {
      const gate = gates[i];
      gate.levelPortal.enabled = collected >= gate.gearGate.gearsNeeded;
    }
  },
});
