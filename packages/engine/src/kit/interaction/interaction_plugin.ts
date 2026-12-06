/**
 * Plugin "kitInteraction" (M16 contract §4): Interactables: the focus per Local Player, interacted and the prompts.
 *
 * Seeded with the feature's Components and events; stream A adds its Resources and Systems
 * (System names `kitInteraction.<name>`).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { Interactable } from "../kit_components.ts";
import { Interacted } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitInteraction": Interactables: the focus per Local Player, interacted and the prompts. */
export function createInteractionPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitInteraction",
    doc: "Interactables: the focus per Local Player, interacted and the prompts.",
    components: [Interactable],
    events: [Interacted],
  });
}
