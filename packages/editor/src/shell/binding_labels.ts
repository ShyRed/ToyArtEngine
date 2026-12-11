/**
 * Binding labels for tooltips (M22 §8.3): the current binding of a palette command, from the
 * input runtime's bindings of its editor Action, else the command's own shortcut, as a display
 * label ("Ctrl+Z", "W").
 *
 * @module
 */

import { shortcutLabel } from "@toyart/input";
import type { SessionInternals } from "../session/editor_state.ts";
import { actionBindings, EDITOR_ACTIONS } from "../shortcuts/editor_actions.ts";
import type { BindingLabelLookup } from "../ui/tooltip.tsx";

/** The lookup the shell provides to every `IconButton`. */
export function sessionBindingLabels(internals: SessionInternals): BindingLabelLookup {
  return (id) => {
    const action = EDITOR_ACTIONS.find((entry) => entry.command === id || entry.action === id);
    const tool = id.startsWith("tool.")
      ? internals.extensions.tools.find((candidate) => `tool.${candidate.name}` === id)
      : undefined;
    const binding = action !== undefined
      ? actionBindings(internals.host.input.bindings, action)[0]
      : tool?.shortcut ?? internals.commands().find((command) => command.id === id)?.shortcut;
    return binding === undefined ? undefined : shortcutLabel(binding);
  };
}
