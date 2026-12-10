/**
 * The profiler panel (M22 §12.2, F3): the rows of `profiler_rows.ts` (fps, frame ms, Ticks, the
 * M24 Render Pass Report, physics, memory, Quality, style, programs, network, the profile line and
 * the Work Queues) as a Studio-themed list of `tae-row`s. It writes the rows when it mounts and
 * then at most 4 times per second (the refresh clock of `debug_overlay.ts`), changing only the
 * values that changed. Each value element carries `data-toyart-overlay-<key>` (the M01 selectors,
 * e.g. `[data-toyart-overlay-backend]`); the root carries the marker `data-toyart-dev-panel=
 * "profiler"` (a `check:bundle` forbidden string).
 *
 * Plain DOM, so `profiler_panel_test.ts` runs it on the fake document. Mounted by the Tool Dock or
 * the editor through the panel set (`mount_dev_panels.tsx`).
 *
 * @module
 */

import type { DebugOverlay } from "../debug_overlay.ts";
import { overlayRows, overlaySnapshot } from "../profiler_rows.ts";
import { devPanelStyle } from "./dev_panels_css.ts";

/** What the panel reads from the profiler switch. */
export type ProfilerFeed = Pick<DebugOverlay, "source" | "ticksLastFrame" | "onRefresh">;

/** Renders the profiler panel into `element`; returns its cleanup. */
export function renderProfilerPanel(
  element: HTMLElement,
  feed: ProfilerFeed,
  t: (key: string) => string,
): () => void {
  const document = element.ownerDocument;
  const section = document.createElement("section");
  section.setAttribute("class", "tae-section toy-dev-panel toy-dev-profiler");
  section.setAttribute("data-toyart-dev-panel", "profiler");
  section.setAttribute("data-toyart-debug-overlay", "");
  section.setAttribute("aria-label", t("engine.dev.profiler"));
  section.append(devPanelStyle(document));
  const list = document.createElement("div");
  list.setAttribute("class", "toy-dev-profiler__rows");
  section.append(list);
  element.append(section);
  const values = new Map<string, HTMLElement>();

  const write = () => {
    for (const row of overlayRows(overlaySnapshot(feed.source, feed.ticksLastFrame))) {
      let value = values.get(row.key);
      if (value === undefined) {
        const line = document.createElement("div");
        line.setAttribute("class", "tae-row toy-dev-profiler__row");
        const label = document.createElement("span");
        label.setAttribute("class", "toy-dev-profiler__label");
        label.textContent = row.label;
        value = document.createElement("span");
        value.setAttribute("class", "toy-dev-profiler__value");
        value.setAttribute(`data-toyart-overlay-${row.key}`, "");
        line.append(label, value);
        list.append(line);
        values.set(row.key, value);
      }
      if (value.textContent !== row.value) value.textContent = row.value;
    }
  };

  write();
  const stop = feed.onRefresh(write);
  return () => {
    stop();
    section.remove();
  };
}
