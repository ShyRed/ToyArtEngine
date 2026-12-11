/** @jsxImportSource preact */
/**
 * A toolbar button for a palette command (M08 §19, M22 §8.3): an {@link IconButton} carrying the
 * command id as `data-editor-action`, labelled with the command's title, its tooltip showing the
 * current binding. Commands a session does not have render nothing.
 *
 * @module
 */

import type { VNode } from "preact";
import type { SessionInternals } from "../session/editor_state.ts";
import { IconButton } from "../ui/icon_button.tsx";
import type { IconName } from "../ui/ui_imports.ts";

/** Props of {@link ActionButton}. */
export interface ActionButtonProps {
  readonly internals: SessionInternals;
  /** Palette command id. */
  readonly id: string;
  readonly icon: IconName;
  readonly pressed?: boolean;
  readonly disabled?: boolean;
  /** Tooltip text in place of the command title ("Undo Move 3 Entities"). */
  readonly tooltip?: string;
  readonly class?: string;
}

/** One command button. */
export function ActionButton(props: ActionButtonProps): VNode | null {
  const command = props.internals.commands().find((candidate) => candidate.id === props.id);
  if (command === undefined) return null;
  return (
    <IconButton
      icon={props.icon}
      label={command.title}
      action={props.id}
      tooltip={props.tooltip}
      pressed={props.pressed}
      disabled={props.disabled}
      class={props.class}
      onClick={() => void props.internals.runCommand(props.id)}
    />
  );
}
