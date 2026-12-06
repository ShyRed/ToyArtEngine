/**
 * Plugin "kitDialogue" (M16 contract §13): Dialogue: speakers, speech bubbles, the choice Screen and ChooseDialogue online.
 *
 * Seeded with the feature's Components and events; stream B adds its Resources and Systems
 * (System names `kitDialogue.<name>`).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { DialogueSpeaker } from "../kit_components.ts";
import { DialogueEnded, DialogueStarted } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitDialogue": Dialogue: speakers, speech bubbles, the choice Screen and ChooseDialogue online. */
export function createDialoguePlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitDialogue",
    doc: "Dialogue: speakers, speech bubbles, the choice Screen and ChooseDialogue online.",
    components: [DialogueSpeaker],
    events: [DialogueStarted, DialogueEnded],
  });
}
