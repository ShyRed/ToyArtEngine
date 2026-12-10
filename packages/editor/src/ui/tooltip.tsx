/** @jsxImportSource preact */
/**
 * Tooltips (M22 §8.3): a `role="tooltip"` element tied to its control by `aria-describedby`,
 * shown after {@link TOOLTIP_DELAY_MS} of hover or at once on keyboard focus, with the label and
 * the current binding ("Move (W)"). Bindings come from {@link BindingLabels}, which the shell
 * provides from the input runtime; outside the shell no binding shows.
 *
 * @module
 */

import { createContext, type VNode } from "preact";

/** TUNED (M22 §8.3): hover time before a tooltip shows. */
export const TOOLTIP_DELAY_MS = 500;

/** The display label of a command's or Action's current binding ("Ctrl+Z"), or undefined. */
export type BindingLabelLookup = (action: string) => string | undefined;

/** The binding lookup of the editor shell (default: no bindings). */
export const BindingLabels = createContext<BindingLabelLookup>(() => undefined);

/** "Label (Binding)", or the label alone. */
export function tooltipText(label: string, binding: string | undefined): string {
  return binding === undefined || binding === "" ? label : `${label} (${binding})`;
}

let nextId = 0;

/** A fresh element id for a tooltip. */
export function tooltipId(): string {
  nextId++;
  return `tae-tooltip-${nextId}`;
}

/** The tooltip element (hidden while closed, so `aria-describedby` still names it). */
export function Tooltip(
  props: { readonly id: string; readonly text: string; readonly open: boolean },
): VNode {
  return (
    <span id={props.id} role="tooltip" class="tae-tooltip" hidden={!props.open}>
      {props.text}
    </span>
  );
}
