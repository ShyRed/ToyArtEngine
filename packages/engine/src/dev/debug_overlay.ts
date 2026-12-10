/**
 * The DEV-08 debug overlay (§8.4 of the M01 contract, §10.4 of the M02 contract): a small HTML
 * panel in the Overlay's `dev` layer (M05 §4.1, a content-sized stack at the top right), toggled with F3 or `game.debug.overlay`. It shows FPS, frame ms, Ticks
 * in the last Frame, dropped Ticks, the renderer backend, the Entity count, draw calls, triangles,
 * physics bodies (awake / total), Character Controllers and the last physics step's ms, JS heap
 * MB (where `performance.memory` exists), and M03's rows (§12.6): the Quality Preset, the style
 * (base blend, layer count, a running transition) and the live GPU programs with the recompile
 * guard's rebuild count (TAE2013), M09's network rows (§11.5) while the Game has a realtime
 * client: `net` (status, encoding, Join Code, Players), `rtt` (RTT ± jitter), `bandwidth` (in / out
 * kB/s) and `loss` (the simulated loss), and M18's profile line (§5.2: simulation, render CPU and
 * GPU ms, the resolution scale and the Quality, or "profile off"), and M24's pass row (§4.3: the
 * render passes and shadow maps with draw calls, largest first). It writes the DOM at most 4 times per second. F4 toggles
 * the physics debug view (`physics.debugView`, also `game.debug.physics`).
 *
 * The frame-time graph and Chunk states arrive with the features they display (owner decision,
 * §17).
 *
 * Internal module: engine's `engine.overlay` System (postRender) calls `update()` every Frame.
 *
 * @module
 */

import type { TimeControl, World } from "@toyart/core";
import type { PhysicsWorld } from "@toyart/physics";
import type { QualityLevel, Renderer } from "@toyart/render";
import type { StyleState } from "@toyart/style";
import type { GameRoom } from "../net/game_room.ts";
import type { GameProfiler } from "../profiling/game_profiler.ts";
import { renderPassEntries, type RenderPassEntry } from "../profiling/render_pass_entries.ts";

/** The profile line's numbers, or null while profiling is off (a report allocates: 4 per second). */
function overlayProfile(source: OverlaySource): OverlayProfile | null {
  const profiler = source.profiler;
  if (profiler === undefined || !profiler.enabled) return null;
  const report = profiler.report();
  return {
    simulationMs: report.simulationMs.mean,
    renderCpuMs: report.renderCpuMs.mean,
    gpuMs: report.gpuMs?.mean ?? null,
    scale: source.renderer.stats.scale,
    quality: source.renderer.quality,
  };
}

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
  /** Since M24 (§4.3): the passes and shadow maps with draw calls above 0, largest first. */
  readonly passes: readonly RenderPassEntry[];
  /** Physics counters (`physics.stats`), or null without a physics Resource. */
  readonly physics: {
    readonly bodies: number;
    readonly awakeBodies: number;
    readonly characters: number;
    readonly stepMs: number;
  } | null;
  /** null where `performance.memory` does not exist. */
  readonly heapMb: number | null;
  /** The Quality Preset (M03 §12.6). */
  readonly quality: {
    readonly level: QualityLevel;
    readonly auto: boolean;
    readonly switching: boolean;
  };
  /** The style (M03 §12.6), or null without a style Resource. */
  readonly style: {
    readonly blend: Readonly<Record<string, number>>;
    readonly layers: number;
    readonly transitioning: boolean;
  } | null;
  /** Live GPU programs (renderer.stats.programs). */
  readonly programs: number;
  /** Recompile-guard warnings (TAE2013) since the Game was created. */
  readonly rebuilds: number;
  /** The realtime connection (M09 §11.5), or null without a realtime client. */
  readonly net: OverlayNet | null;
  /** The profile line (M18 §5.2), or null while profiling is off. */
  readonly profile: OverlayProfile | null;
}

/** The profile part of an overlay refresh (M18 §5.2): means over the profiler's window. */
export interface OverlayProfile {
  readonly simulationMs: number;
  readonly renderCpuMs: number;
  /** null without GPU timing. */
  readonly gpuMs: number | null;
  /** The effective resolution scale (`renderer.stats.scale`). */
  readonly scale: number;
  readonly quality: QualityLevel;
}

/** The network part of an overlay refresh (M09 §11.5). */
export interface OverlayNet {
  /** `game.room.status`. */
  readonly status: string;
  readonly encoding: string;
  /** The Room's Join Code, or null outside a Room. */
  readonly joinCode: string | null;
  readonly players: number;
  /** NaN before the first Pong. */
  readonly rttMs: number;
  readonly jitterMs: number;
  readonly inBytesPerSecond: number;
  readonly outBytesPerSecond: number;
  /** The simulator's loss over the last 10 s, percent. */
  readonly lossPercent: number;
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
    { key: "passes", label: "Passes", value: passesLabel(snapshot.passes) },
  ];
  const physics = snapshot.physics;
  if (physics !== null) {
    rows.push(
      { key: "bodies", label: "Bodies", value: `${physics.awakeBodies} / ${physics.bodies}` },
      { key: "characters", label: "Characters", value: String(physics.characters) },
      { key: "physics-ms", label: "Physics", value: `${physics.stepMs.toFixed(2)} ms` },
    );
  }
  if (snapshot.heapMb !== null) {
    rows.push({ key: "heap", label: "JS heap", value: `${snapshot.heapMb.toFixed(1)} MB` });
  }
  rows.push({ key: "quality", label: "Quality", value: qualityLabel(snapshot.quality) });
  if (snapshot.style !== null) {
    rows.push({ key: "style", label: "Style", value: styleLabel(snapshot.style) });
  }
  rows.push({
    key: "programs",
    label: "Programs",
    value: `${snapshot.programs} programs · ${snapshot.rebuilds} rebuilds`,
  });
  if (snapshot.net !== null) rows.push(...netRows(snapshot.net));
  rows.push({ key: "profile", label: "Profile", value: profileLabel(snapshot.profile) });
  return rows;
}

/** "scene 140 · shadow[0] 61 · outline 12" (draw calls per pass, largest first), or "none". */
export function passesLabel(passes: readonly RenderPassEntry[]): string {
  if (passes.length === 0) return "none";
  return passes.map((pass) => `${pass.name} ${pass.drawCalls}`).join(" · ");
}

/** "sim 1.2 · render 3.4 · gpu 5.6 ms · res 0.8 · low" while profiling, else "profile off". */
export function profileLabel(profile: OverlayProfile | null): string {
  if (profile === null) return "profile off";
  const gpu = profile.gpuMs === null ? "–" : profile.gpuMs.toFixed(1);
  const sim = profile.simulationMs.toFixed(1);
  const render = profile.renderCpuMs.toFixed(1);
  const res = profile.scale.toFixed(1);
  return `sim ${sim} · render ${render} · gpu ${gpu} ms · res ${res} · ${profile.quality}`;
}

/** The M09 rows `net`, `rtt`, `bandwidth` and `loss` (§11.5). */
export function netRows(net: OverlayNet): OverlayRow[] {
  const room = net.joinCode === null
    ? "no Room"
    : `${net.joinCode} · ${net.players} ${net.players === 1 ? "Player" : "Players"}`;
  const rtt = Number.isFinite(net.rttMs)
    ? `${net.rttMs.toFixed(0)} ± ${net.jitterMs.toFixed(0)} ms`
    : "–";
  const kb = (bytes: number) => (bytes / 1000).toFixed(1);
  return [
    { key: "net", label: "Net", value: `${net.status} · ${net.encoding} · ${room}` },
    { key: "rtt", label: "RTT", value: rtt },
    {
      key: "bandwidth",
      label: "Bandwidth",
      value: `${kb(net.inBytesPerSecond)} in / ${kb(net.outBytesPerSecond)} out kB/s`,
    },
    { key: "loss", label: "Loss", value: `${net.lossPercent.toFixed(1)} %` },
  ];
}

/** "high (auto)", "medium · switching". */
export function qualityLabel(quality: OverlaySnapshot["quality"]): string {
  const auto = quality.auto ? " (auto)" : "";
  return `${quality.level}${auto}${quality.switching ? " · switching" : ""}`;
}

/**
 * "diorama 0.70 · storybook 0.30 · 2 layers · transitioning": the base blend weights in insertion
 * order, then the layer count and a running transition or layer fade, when there are any.
 */
export function styleLabel(style: NonNullable<OverlaySnapshot["style"]>): string {
  const parts = Object.entries(style.blend).map(([id, weight]) => `${id} ${weight.toFixed(2)}`);
  if (style.layers > 0) parts.push(`${style.layers} ${style.layers === 1 ? "layer" : "layers"}`);
  if (style.transitioning) parts.push("transitioning");
  return parts.join(" · ");
}

const PANEL_CSS = `
[data-toyart-debug-overlay] {
  position: relative;
  align-self: flex-end;
  min-width: 150px;
  padding: 6px 10px;
  border-radius: 10px;
  background: rgba(43, 36, 32, 0.78);
  color: #fffaf0;
  font: 12px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  pointer-events: none;
  user-select: none;
}
[data-toyart-debug-overlay][hidden] { display: none; }
[data-toyart-debug-overlay] .toyart-overlay-row { display: flex; justify-content: space-between; gap: 12px; }
[data-toyart-debug-overlay] .toyart-overlay-label { opacity: 0.7; }
`;

/** What the overlay reads. `physics` is optional so the panel also works without physics. */
export interface OverlaySource {
  readonly world: World;
  readonly time: TimeControl;
  readonly renderer: Renderer;
  readonly physics?: PhysicsWorld;
  /** The style Resource; the style row is left out without it. */
  readonly style?: StyleState;
  /** Recompile-guard warnings (TAE2013) so far; 0 without it. */
  readonly rebuilds?: () => number;
  /** `game.room` (M09 §11.5); the network rows show while it has a realtime client. */
  readonly room?: GameRoom;
  /** `game.profiler` (M18 §5.2); the profile line reads its report while enabled. */
  readonly profiler?: GameProfiler;
}

/**
 * Create the panel inside `root` (the ui runtime's `dev` layer; it stacks with the dev console and
 * the dev tools panel). `bindDebugKeys` adds a window keydown listener: F3 toggles the panel, F4
 * toggles the physics debug view.
 */
export function createDebugOverlay(
  root: HTMLElement,
  source: OverlaySource,
  options: { readonly visible: boolean; readonly bindDebugKeys: boolean },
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
      passes: renderPassEntries(stats.passes),
      physics: source.physics === undefined ? null : {
        bodies: source.physics.stats.bodies,
        awakeBodies: source.physics.stats.awakeBodies,
        characters: source.physics.stats.characters,
        stepMs: source.physics.stats.stepMs,
      },
      heapMb: typeof memory?.usedJSHeapSize === "number"
        ? memory.usedJSHeapSize / (1024 * 1024)
        : null,
      quality: {
        level: source.renderer.quality,
        auto: source.renderer.autoQuality,
        switching: source.renderer.qualitySwitching,
      },
      style: source.style === undefined ? null : {
        blend: source.style.base.blend,
        layers: source.style.layers().length,
        transitioning: source.style.transitioning,
      },
      programs: stats.programs,
      rebuilds: source.rebuilds?.() ?? 0,
      net: overlayNet(source.room),
      profile: overlayProfile(source),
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
    const key = debugKey(event);
    if (key === null) return;
    event.preventDefault(); // F3 is the browser's "find next", F4 closes windows in some browsers
    if (key === "F4") {
      if (source.physics !== undefined) source.physics.debugView = !source.physics.debugView;
      return;
    }
    visible = !visible;
    applyVisibility();
  };
  const view = document.defaultView;
  if (options.bindDebugKeys) view?.addEventListener("keydown", onKeyDown);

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
      if (options.bindDebugKeys) view?.removeEventListener("keydown", onKeyDown);
      panel.remove();
    },
  };
}

/**
 * The network part of a refresh, or null without a realtime client (an offline `game.room` has
 * none, so the overlay shows no net rows then).
 */
export function overlayNet(room: GameRoom | undefined): OverlayNet | null {
  const client = room?.realtime ?? null;
  if (room === undefined || client === null) return null;
  const info = room.info;
  return {
    status: room.status,
    encoding: client.encoding,
    joinCode: info?.joinCode ?? null,
    players: info?.players ?? 0,
    rttMs: client.clock.rttMs,
    jitterMs: client.clock.jitterMs,
    inBytesPerSecond: client.stats.inBytesPerSecond,
    outBytesPerSecond: client.stats.outBytesPerSecond,
    lossPercent: client.stats.lossPercent,
  };
}

/** "F3" (overlay), "F4" (physics debug view) or null for any other key. */
export function debugKey(
  event: { readonly code?: string; readonly key?: string },
): "F3" | "F4" | null {
  if (event.code === "F3" || event.key === "F3") return "F3";
  if (event.code === "F4" || event.key === "F4") return "F4";
  return null;
}
