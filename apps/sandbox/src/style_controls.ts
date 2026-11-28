/**
 * The split view's HTML controls (M03 contract §13.2), placed in pane 3's Overlay:
 *
 * - a range slider (0..1, step 0.01) that calls `pane3.style.set(sliderBlend(x))`;
 * - an "Animate 2 s" button that calls `pane3.style.transition(..., { durationS: 2 })` toward the
 *   other end;
 * - a live readout of `renderer.stats.programs` and `nodeBuilds` per pane, plus the node builds
 *   since the last style change: the zero-recompile evidence on screen.
 *
 * DOM only (checklist item 11: no UI in the canvas). Elements carry `data-split-*` attributes for
 * `e2e/split_view.e2e.ts`.
 *
 * @module
 */

import type { BrowserGame, StyleSpec } from "@toyart/engine";

const CONTROLS_CSS = `
[data-split-controls] { position: absolute; left: 8px; right: 8px; bottom: 8px; z-index: 3;
  pointer-events: auto; display: grid; gap: 6px; padding: 8px 10px; border-radius: 10px;
  background: #fff4dee6; color: #3b3552; font: 12px system-ui, sans-serif; }
[data-split-controls] .split-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
[data-split-controls] input[type=range] { flex: 1 1 120px; min-width: 0; }
[data-split-controls] button { font: inherit; padding: 4px 10px; border-radius: 8px;
  border: 1px solid #b8a99a; background: #f6ebd9; color: inherit; cursor: pointer; }
[data-split-readout] { font-variant-numeric: tabular-nums; }
`;

const PANE_NAMES = ["Diorama", "Storybook", "Blend"];

/** The Preset Blend of the slider position `x` (0 = Diorama, 1 = Storybook). */
export function sliderBlend(x: number): StyleSpec {
  const t = Math.min(1, Math.max(0, x));
  return { blend: { diorama: 1 - t, storybook: t } };
}

/** One readout line of a pane. */
export function readoutText(
  name: string,
  stats: { readonly programs: number; readonly nodeBuilds: number },
  buildsSinceChange: number,
): string {
  return `${name}: ${stats.programs} programs · ${stats.nodeBuilds} node builds · ` +
    `Δ ${buildsSinceChange} since the last style change`;
}

/** Mount the slider, the button and the readout in `pane` (pane 3's container). */
export function mountStyleControls(pane: HTMLElement, games: readonly BrowserGame[]): void {
  const doc = pane.ownerDocument;
  const blend = games[2];
  const style = doc.createElement("style");
  style.textContent = CONTROLS_CSS;
  doc.head.append(style);
  const host = pane.querySelector<HTMLElement>("[data-toyart-overlay]") ?? pane;
  const panel = doc.createElement("div");
  panel.setAttribute("data-split-controls", "");
  host.append(panel);

  const row = doc.createElement("label");
  row.className = "split-row";
  row.append("Diorama");
  const slider = doc.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "1";
  slider.step = "0.01";
  slider.value = "0.5";
  slider.setAttribute("data-split-blend", "");
  slider.setAttribute("aria-label", "Blend from Diorama to Storybook");
  row.append(slider, "Storybook");
  const animate = doc.createElement("button");
  animate.type = "button";
  animate.textContent = "Animate 2 s";
  animate.setAttribute("data-split-animate", "");
  row.append(animate);
  panel.append(row);

  const lines = games.map((_, index) => {
    const line = doc.createElement("div");
    line.setAttribute("data-split-readout", String(index + 1));
    panel.append(line);
    return line;
  });
  /** nodeBuilds of every pane at the last style change. */
  let baseline = games.map((game) => game.renderer.stats.nodeBuilds);
  const markChange = () => {
    baseline = games.map((game) => game.renderer.stats.nodeBuilds);
  };

  slider.addEventListener("input", () => {
    blend.style.set(sliderBlend(Number(slider.value)));
    markChange();
  });
  animate.addEventListener("click", () => {
    const target = Number(slider.value) < 0.5 ? 1 : 0;
    blend.style.transition(sliderBlend(target), { durationS: 2 });
    slider.value = String(target);
    markChange();
  });

  const update = () => {
    if (!pane.isConnected) return;
    games.forEach((game, index) => {
      const stats = game.renderer.stats;
      const since = stats.nodeBuilds - baseline[index];
      lines[index].textContent = readoutText(PANE_NAMES[index], stats, since);
      lines[index].dataset.programs = String(stats.programs);
      lines[index].dataset.nodeBuilds = String(stats.nodeBuilds);
      lines[index].dataset.buildsSinceChange = String(since);
    });
    animate.disabled = blend.style.transitioning;
    doc.defaultView?.requestAnimationFrame(update);
  };
  update();
}
