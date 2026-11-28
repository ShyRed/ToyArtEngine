/**
 * Plugin "sandboxReference": the sandbox-only helpers of the M03 Reference Levels (contract
 * §13.1): the visual Component `scheduledBurst` and the System `sandboxReference.scheduledBursts`,
 * which emits particle bursts at fixed Ticks so captures show particles deterministically.
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/engine";
import { ScheduledBurst, scheduledBurstsSystem } from "./scheduled_bursts.ts";

/** Plugin "sandboxReference" (see the module doc). */
export const sandboxReference: Plugin = definePlugin({
  name: "sandboxReference",
  doc: "Sandbox-only helpers of the Reference Levels: particle bursts at fixed Ticks.",
  components: [ScheduledBurst],
  systems: { scheduledBursts: scheduledBurstsSystem },
});
