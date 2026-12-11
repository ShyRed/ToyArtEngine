/**
 * The tooltip of an icon-only control in the engine's tools (M22 §8.3): a `role="tooltip"` element
 * appended to the control's container, linked with `aria-describedby`, shown at once on keyboard focus and after
 * {@link TOOLTIP_HOVER_DELAY_MS} of hover, hidden on blur, pointer leave and Escape. Its text is
 * the label plus the binding ("Close (Esc)"), styled by the Studio class `tae-tooltip`.
 *
 * Internal module (dev and automation builds).
 *
 * @module
 */

/** Hover time before a tooltip shows, ms (M22 §8.3). */
export const TOOLTIP_HOVER_DELAY_MS = 500;

/** The text a tooltip shows: the label, then the binding in parentheses when there is one. */
export function tooltipText(label: string, binding?: string): string {
  return binding === undefined || binding === "" ? label : `${label} (${binding})`;
}

/** The DOM a tooltip needs from its control. */
export interface TooltipControl {
  readonly ownerDocument: { createElement(tag: string): HTMLElement };
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, listener: (event: Event) => void): void;
}

/** Where the tooltip element goes (the control's wrapper, positioned by the Studio CSS). */
export interface TooltipContainer {
  append(...nodes: Node[]): void;
}

let nextTooltipId = 0;

/** Timers, injected by tests. */
export interface TooltipTimers {
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

const browserTimers: TooltipTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms) as unknown as number,
  clearTimeout: (id) => clearTimeout(id),
};

/**
 * Adds a tooltip for `control` with `text` to `container`; returns the tooltip element (removed
 * with the container).
 */
export function attachTooltip(
  control: TooltipControl,
  container: TooltipContainer,
  text: string,
  timers: TooltipTimers = browserTimers,
): HTMLElement {
  const tooltip = control.ownerDocument.createElement("span");
  const id = `toyart-tool-tooltip-${++nextTooltipId}`;
  tooltip.setAttribute("id", id);
  tooltip.setAttribute("role", "tooltip");
  tooltip.setAttribute("class", "tae-tooltip");
  tooltip.toggleAttribute("hidden", true);
  tooltip.textContent = text;
  control.setAttribute("aria-describedby", id);
  container.append(tooltip as unknown as Node);
  let timer: number | null = null;
  const cancel = () => {
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
  };
  const show = () => {
    cancel();
    tooltip.toggleAttribute("hidden", false);
  };
  const hide = () => {
    cancel();
    tooltip.toggleAttribute("hidden", true);
  };
  control.addEventListener("focus", show);
  control.addEventListener("blur", hide);
  control.addEventListener("pointerenter", () => {
    cancel();
    timer = timers.setTimeout(show, TOOLTIP_HOVER_DELAY_MS);
  });
  control.addEventListener("pointerleave", hide);
  control.addEventListener("keydown", (event) => {
    if ((event as KeyboardEvent).key === "Escape") hide();
  });
  return tooltip;
}
