/**
 * The DEV-08 debug overlay (§8.4): a small HTML panel in the Overlay root, toggled with F3 or
 * `game.debug.overlay`. It shows FPS, frame ms, Ticks in the last Frame, dropped Ticks, the renderer
 * backend, the Entity count, draw calls, triangles and JS heap MB (where `performance.memory` exists),
 * and writes the DOM at most 4 times per second.
 *
 * The frame-time graph, network stats and Chunk states arrive with the features they display (owner
 * decision, §17).
 *
 * Internal module: engine's `engine.overlay` System (postRender) calls `update()` every Frame.
 *
 * @module
 */

import type { TimeControl, World } from "@toyart/core";
import type { Renderer } from "@toyart/render";

/** What one overlay refresh shows. */
export interface OverlaySnapshot {
  readonly fps: number;
  readonly frameMs: number;
  readonly ticksLastFrame: number;
  readonly droppedTicks: number;
  readonly backend: Renderer["backend"];
  readonly entities: number;
  readonly drawCalls: number;
  readonly triangles: number;
  /** null where `performance.memory` does not exist. */
  readonly heapMb: number | null;
}

/** One labelled row; `key` names the value element (`data-toyart-overlay-<key>`). */
export interface OverlayRow {
  readonly key: string;
  readonly label: string;
  readonly value: string;
}

/** The overlay as engine drives it. */
export interface DebugOverlay {
  /** Shown or hidden; showing refreshes at once. */
  visible: boolean;
  /** Called every Frame by `engine.overlay`; writes the DOM at most 4 times per second. */
  update(): void;
  /** Remove the panel and the F3 listener. */
  dispose(): void;
}

/** Minimum milliseconds between two DOM writes (4 per second). */
export const OVERLAY_WRITE_INTERVAL_MS = 250;

/** Display name of a renderer backend. */
export function backendLabel(backend: Renderer["backend"]): string {
  return backend === "webgpu" ? "WebGPU" : backend === "webgl2" ? "WebGL2" : "none";
}

/** The rows the panel shows, in order. Pure, so it is testable without a DOM. */
export function overlayRows(snapshot: OverlaySnapshot): OverlayRow[] {
  const rows: OverlayRow[] = [
    { key: "fps", label: "FPS", value: snapshot.fps.toFixed(0) },
    { key: "frame-ms", label: "Frame", value: `${snapshot.frameMs.toFixed(1)} ms` },
    { key: "ticks", label: "Ticks", value: String(snapshot.ticksLastFrame) },
    { key: "dropped", label: "Dropped", value: String(snapshot.droppedTicks) },
    { key: "backend", label: "Backend", value: backendLabel(snapshot.backend) },
    { key: "entities", label: "Entities", value: String(snapshot.entities) },
    { key: "draw-calls", label: "Draw calls", value: String(snapshot.drawCalls) },
    { key: "triangles", label: "Triangles", value: String(snapshot.triangles) },
  ];
  if (snapshot.heapMb !== null) {
    rows.push({ key: "heap", label: "JS heap", value: `${snapshot.heapMb.toFixed(1)} MB` });
  }
  return rows;
}

const PANEL_CSS = `
[data-toyart-debug-overlay] {
  position: absolute;
  top: 8px;
  left: 8px;
  min-width: 150px;
  padding: 6px 10px;
  border-radius: 10px;
  background: rgba(43, 36, 32, 0.78);
  color: #fffaf0;
  font: 12px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  pointer-events: none;
  user-select: none;
  z-index: 10;
}
[data-toyart-debug-overlay][hidden] { display: none; }
[data-toyart-debug-overlay] .toyart-overlay-row { display: flex; justify-content: space-between; gap: 12px; }
[data-toyart-debug-overlay] .toyart-overlay-label { opacity: 0.7; }
`;

/**
 * Create the panel inside `root` (the Overlay root). `bindF3` adds a window keydown listener that
 * toggles it.
 */
export function createDebugOverlay(
  root: HTMLElement,
  source: { readonly world: World; readonly time: TimeControl; readonly renderer: Renderer },
  options: { readonly visible: boolean; readonly bindF3: boolean },
): DebugOverlay {
  const document = root.ownerDocument;
  const panel = document.createElement("div");
  panel.setAttribute("data-toyart-debug-overlay", "");
  const style = document.createElement("style");
  style.textContent = PANEL_CSS;
  panel.append(style);
  const values = new Map<string, HTMLElement>();
  root.append(panel);

  let visible = options.visible;
  let lastWrite = -Infinity;
  let previousTick = source.time.tick;
  let ticksLastFrame = 0;

  const snapshot = (): OverlaySnapshot => {
    const stats = source.renderer.stats;
    const memory = (performance as { memory?: { usedJSHeapSize?: number } }).memory;
    return {
      fps: stats.fps,
      frameMs: stats.frameMs,
      ticksLastFrame,
      droppedTicks: source.time.droppedTicks,
      backend: source.renderer.backend,
      entities: source.world.size,
      drawCalls: stats.drawCalls,
      triangles: stats.triangles,
      heapMb: typeof memory?.usedJSHeapSize === "number"
        ? memory.usedJSHeapSize / (1024 * 1024)
        : null,
    };
  };

  const write = () => {
    lastWrite = performance.now();
    for (const row of overlayRows(snapshot())) {
      let value = values.get(row.key);
      if (value === undefined) {
        const line = document.createElement("div");
        line.className = "toyart-overlay-row";
        const label = document.createElement("span");
        label.className = "toyart-overlay-label";
        label.textContent = row.label;
        value = document.createElement("span");
        value.setAttribute(`data-toyart-overlay-${row.key}`, "");
        line.append(label, value);
        panel.append(line);
        values.set(row.key, value);
      }
      if (value.textContent !== row.value) value.textContent = row.value;
    }
  };

  const applyVisibility = () => {
    panel.hidden = !visible;
    if (visible) write();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.code !== "F3" && event.key !== "F3") return;
    event.preventDefault(); // F3 is the browser's "find next"
    visible = !visible;
    applyVisibility();
  };
  const view = document.defaultView;
  if (options.bindF3) view?.addEventListener("keydown", onKeyDown);

  applyVisibility();

  return {
    get visible() {
      return visible;
    },
    set visible(value: boolean) {
      if (value === visible) return;
      visible = value;
      applyVisibility();
    },
    update() {
      const tick = source.time.tick;
      ticksLastFrame = tick - previousTick;
      previousTick = tick;
      if (!visible || performance.now() - lastWrite < OVERLAY_WRITE_INTERVAL_MS) return;
      write();
    },
    dispose() {
      if (options.bindF3) view?.removeEventListener("keydown", onKeyDown);
      panel.remove();
    },
  };
}
