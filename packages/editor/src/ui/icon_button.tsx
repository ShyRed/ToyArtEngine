/** @jsxImportSource preact */
/**
 * `IconButton` (M22 §8.3): every icon-only control of the editor and the dev tools. A
 * `<button aria-label=label>` with an {@link Icon} and a tooltip showing the label and the
 * action's current binding. `action` (a palette command id such as `editor.toolMove`) is also
 * written as `data-editor-action`, the selector the e2e tests and the test hooks use.
 *
 * @module
 */

import type { VNode } from "preact";
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "./icon.tsx";
import { BindingLabels, Tooltip, TOOLTIP_DELAY_MS, tooltipId, tooltipText } from "./tooltip.tsx";
import type { IconName } from "./ui_imports.ts";

/** Props of {@link IconButton}. */
export interface IconButtonProps {
  readonly icon: IconName;
  /** Accessible name and tooltip text. */
  readonly label: string;
  /** The palette command or editor Action the button runs (its binding shows in the tooltip). */
  readonly action?: string;
  readonly onClick: (event: MouseEvent) => void;
  /** Toggle state (`aria-pressed`); absent for plain buttons. */
  readonly pressed?: boolean;
  /** Implementation addition: disables the button. */
  readonly disabled?: boolean;
  /** Implementation addition: tooltip text in place of the label ("Undo Move 3 Entities"). */
  readonly tooltip?: string;
  /** Implementation addition: an extra class (`tae-dirty`). */
  readonly class?: string;
}

/** True when `element` got focus from the keyboard (`:focus-visible`). */
function focusVisible(element: Element | null): boolean {
  try {
    return element?.matches(":focus-visible") ?? false;
  } catch {
    return false; // engines without :focus-visible
  }
}

/**
 * Esc on a button with a tooltip (WCAG 1.4.13: dismissible without moving focus): `dismiss` closes
 * it and cancels a pending one. An open tooltip takes the key (it stops propagating); with none
 * open the editor's own Esc handling (cancel a drag, deselect) still gets it.
 */
export function dismissTooltipOnEscape(
  event: Pick<KeyboardEvent, "key" | "preventDefault" | "stopPropagation">,
  open: boolean,
  dismiss: () => void,
): void {
  if (event.key !== "Escape") return;
  dismiss();
  if (!open) return;
  event.preventDefault();
  event.stopPropagation();
}

/** An icon-only button with a tooltip. */
export function IconButton(props: IconButtonProps): VNode {
  const bindingOf = useContext(BindingLabels);
  const [open, setOpen] = useState(false);
  const [id] = useState(tooltipId);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  const text = tooltipText(
    props.tooltip ?? props.label,
    props.action === undefined ? undefined : bindingOf(props.action),
  );
  return (
    <button
      type="button"
      class={props.class === undefined ? "tae-icon-button" : `tae-icon-button ${props.class}`}
      aria-label={props.label}
      aria-describedby={id}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      data-editor-action={props.action}
      onClick={props.onClick}
      onPointerEnter={() => {
        stop();
        timer.current = setTimeout(() => setOpen(true), TOOLTIP_DELAY_MS);
      }}
      onPointerLeave={() => {
        stop();
        setOpen(false);
      }}
      onFocus={(event) => {
        if (focusVisible(event.currentTarget as Element)) setOpen(true);
      }}
      onBlur={() => setOpen(false)}
      onKeyDown={(event) =>
        dismissTooltipOnEscape(event, open, () => {
          stop();
          setOpen(false);
        })}
    >
      <Icon name={props.icon} />
      <Tooltip id={id} text={text} open={open} />
    </button>
  );
}
