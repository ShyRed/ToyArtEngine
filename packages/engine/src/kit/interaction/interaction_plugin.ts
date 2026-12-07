/**
 * Plugin "kitInteraction" (M16 contract §4): Interactables: the focus per Local Player,
 * `interacted` and the prompts.
 *
 * | System                     | Phase     | Work                                                   |
 * | -------------------------- | --------- | ------------------------------------------------------ |
 * | `kitInteraction.focus`     | postTick  | nearest interactable per slot; `interacted` on press   |
 * | `kitInteraction.prompts`   | preRender | anchored Glyph + verb per focused slot (browser only)  |
 *
 * Resource `interactionFocus`: `focus(slot)`.
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { Interactable } from "../kit_components.ts";
import { Interacted } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import { addOptInStringsTo } from "../../opt_in_strings.ts";
import { InteractionFocusResource } from "./interaction_focus.ts";
import { createPromptSystem, disposePrompts } from "./interaction_prompts.ts";
import { interactionFocusSystem } from "./interaction_system.ts";

/** Plugin "kitInteraction": Interactables: the focus per Local Player, interacted and the prompts. */
export function createInteractionPlugin(options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitInteraction",
    doc: "Interactables: the focus per Local Player, interacted and the prompts.",
    components: [Interactable],
    resources: [InteractionFocusResource],
    events: [Interacted],
    systems: {
      focus: interactionFocusSystem,
      prompts: createPromptSystem(options.interaction.maxPrompts),
    },
    setup(world) {
      addOptInStringsTo(world); // the prompt verbs (engine.kit.prompt.*)
      return () => disposePrompts(world);
    },
  });
}
