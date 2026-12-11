/** @jsxImportSource preact */
/**
 * Small Studio controls the Preact tool panels share (M22 §6.1, §8.3): a sprite icon, an icon
 * button with its tooltip (label and binding, at once on keyboard focus, after 500 ms of hover)
 * and a labelled row.
 *
 * Internal module (dev and automation builds).
 *
 * @module
 */

import type { ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";
import { iconHrefOf } from "../studio_seam.ts";
import { TOOLTIP_HOVER_DELAY_MS, tooltipText } from "../tool_tooltip.ts";

/** A decorative sprite icon (`IconName`). */
export function ToolIcon({ name }: { readonly name: string }) {
  const href = iconHrefOf(name);
  return (
    <svg class="tae-icon" aria-hidden="true" data-icon={name}>
      {href === null ? null : <use href={href} />}
    </svg>
  );
}

let nextId = 0;

/** Props of {@link ToolIconButton}. */
export interface ToolIconButtonProps {
  readonly icon: string;
  /** Localized label: the accessible name and the tooltip. */
  readonly label: string;
  /** The binding shown in the tooltip ("F2"). */
  readonly binding?: string;
  readonly onClick: () => void;
  readonly disabled?: boolean;
  readonly pressed?: boolean;
  /** Extra attributes for tests (`data-toyart-dev-tool`). */
  readonly tool?: string;
}

/** An icon-only button with its tooltip. */
export function ToolIconButton(props: ToolIconButtonProps) {
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useRef(`toyart-tool-button-${++nextId}`);
  const cancel = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  const hide = () => {
    cancel();
    setShown(false);
  };
  return (
    <span class="tae-tooltip-anchor">
      <button
        type="button"
        class="tae-icon-button"
        aria-label={props.label}
        aria-describedby={id.current}
        aria-pressed={props.pressed}
        disabled={props.disabled}
        data-toyart-dev-tool={props.tool}
        onClick={props.onClick}
        onFocus={() => setShown(true)}
        onBlur={hide}
        onPointerEnter={() => {
          cancel();
          timer.current = setTimeout(() => setShown(true), TOOLTIP_HOVER_DELAY_MS);
        }}
        onPointerLeave={hide}
      >
        <ToolIcon name={props.icon} />
      </button>
      <span id={id.current} role="tooltip" class="tae-tooltip" hidden={!shown}>
        {tooltipText(props.label, props.binding)}
      </span>
    </span>
  );
}

/** One labelled row; `label` is already localized. */
export function ToolRow(props: { readonly label: string; readonly children?: ComponentChildren }) {
  return (
    <label class="tae-row">
      <span>{props.label}</span>
      {props.children}
    </label>
  );
}
