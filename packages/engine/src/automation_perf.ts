/**
 * Automation additions of M18 (contract §5.2, §6, §9.1; `ToyArtAutomation` stays `version: 1`):
 * `perf()`, `platform()` and `loseDevice()`, plus the `meanMs` column `__toyart.systems()` gains
 * while profiling. Everything that crosses it is JSON.
 *
 * `perf()` enables profiling on its first call and reports the profiler's window, the renderer's
 * stats, Quality, dynamic resolution, the Frame Rate Cap, the JS heap and the Asset registry's
 * texture bytes. `loseDevice()` calls `renderer.engineSeams.simulateDeviceLoss()` (render §9.4)
 * and resolves `{ restored: false, ms: 0 }` where the renderer has none (headless). Since M23
 * (§7.2) `perf()` also carries `longFrames`, the profiler's last Long Frames.
 *
 * @module
 */

import type { LongFrame, ProfileReport } from "@toyart/core";
import type { GameProfiler } from "./profiling/game_profiler.ts";
import type { FlashStats, QualityLevel, RenderStats } from "@toyart/render";
import type { AutomationHost } from "./automation.ts";
import type { BrowserGame } from "./game.ts";
import type { FrameRateState } from "./frame_rate/frame_rate_controller.ts";
import type { PlatformCapabilities } from "./platform/platform_service.ts";

/** What `__toyart.perf()` returns (M18 §5.2). */
export interface PerfSnapshot {
  readonly report: ProfileReport;
  /** `renderer.stats` (since M21 with `pipelines` and `pipelinesSinceWarmUp`); all zero in headless Games. */
  readonly stats: RenderStats;
  readonly quality: QualityLevel;
  readonly autoQuality: boolean;
  /** `renderer.dynamicResolution.scale` (1 headless). */
  readonly dynamicScale: number;
  readonly frameRate: FrameRateState;
  /** `performance.memory.usedJSHeapSize` in MB where the browser has it, else null. */
  readonly heapMb: number | null;
  /** Texture bytes of the Asset registry in MB. */
  readonly textureMb: number;
  readonly deviceLosses: number;
  readonly flash: FlashStats;
  /** `game.profiler.longFrames()`: the last Long Frames since profiling was enabled (M23 §7.2). */
  readonly longFrames: LongFrame[];
}

/** The M18 automation methods (merged into ToyArtAutomation). */
export interface PerfAutomationMember {
  /** Profile report, render stats, quality, frame rate, memory and flash statistics; enables profiling on the first call. */
  perf(): PerfSnapshot;
  /** The Capability Report (`game.platform.capabilities`). */
  platform(): PlatformCapabilities;
  /** Simulates a GPU device loss and resolves when the restore finished or failed (timeout 10 s). */
  loseDevice(): Promise<{ restored: boolean; ms: number }>;
}

const NO_FLASHES: FlashStats = {
  requested: 0,
  suppressed: 0,
  guardOnsets: 0,
  guardDamped: 0,
  outputOnsetsMaxPerSecond: 0,
};

/** One pass with nothing drawn. */
const NO_DRAWS = { drawCalls: 0, triangles: 0, materials: 0 } as const;

/** The stats of a Game without a renderer. */
const NO_STATS: RenderStats = {
  fps: 0,
  frameMs: 0,
  drawCalls: 0,
  triangles: 0,
  objects: 0,
  programs: 0,
  nodeBuilds: 0,
  pipelinesCreated: 0,
  materials: 0,
  gpuMs: null,
  scale: 1,
  pipelines: 0,
  pipelinesSinceWarmUp: 0,
  passes: {
    passes: {
      scene: NO_DRAWS,
      outline: NO_DRAWS,
      impostor: NO_DRAWS,
      grass: NO_DRAWS,
      decal: NO_DRAWS,
      environment: NO_DRAWS,
      post: NO_DRAWS,
      debug: NO_DRAWS,
      bake: NO_DRAWS,
      other: NO_DRAWS,
    },
    shadowMaps: [],
  },
  generated: {
    batches: 0,
    instances: 0,
    visibleInstances: 0,
    staticBatches: 0,
    pendingJobs: 0,
    appliedJobs: 0,
  },
  owners: { batches: 0, owners: 0, drawnOwners: 0 },
};

const MIB = 1024 * 1024;

/** The JS heap in bytes where `performance.memory` exists (Chromium), else null. */
function heapBytes(): number | null {
  const used = (performance as { memory?: { usedJSHeapSize?: number } }).memory?.usedJSHeapSize;
  return typeof used === "number" ? used : null;
}

/**
 * The System order table with a `meanMs` column while profiling (M18 §5.1): each row whose
 * System the report names gets its mean ms per Frame; the table is unchanged while profiling is off.
 */
export function withMeanMs(table: string, profiler: GameProfiler): string {
  if (!profiler.enabled) return table;
  const meanMs = new Map(profiler.report().systems.map((system) => [system.name, system.meanMs]));
  const lines = table.split("\n");
  return lines.map((line, index) => {
    if (line.trim() === "") return line;
    if (index === 0) return `${line}  meanMs`;
    const ms = meanMs.get(line.trim().split(/\s+/)[2]);
    return ms === undefined ? line : `${line}  ${ms.toFixed(3)}`;
  }).join("\n");
}

/** Builds the M18 automation methods of the Game behind `host`. */
export function createPerfAutomation(host: AutomationHost): PerfAutomationMember {
  const { game, renderer } = host;
  return {
    perf() {
      host.assertUsable("__toyart.perf()");
      if (!game.profiler.enabled) void game.profiler.enable();
      const frameRate = (game as Partial<BrowserGame>).frameRate?.state ??
        { cap: "auto", targetFps: game.platform.displayHz, reason: "display" };
      const heap = heapBytes();
      const snapshot: PerfSnapshot = {
        report: game.profiler.report(),
        stats: renderer?.stats ?? NO_STATS,
        quality: renderer?.quality ?? "low",
        autoQuality: renderer?.autoQuality ?? false,
        dynamicScale: renderer?.dynamicResolution.scale ?? 1,
        frameRate,
        heapMb: heap === null ? null : heap / MIB,
        textureMb: game.assets.stats().bytes.texture / MIB,
        deviceLosses: renderer?.deviceLosses ?? 0,
        flash: renderer?.flashStats ?? NO_FLASHES,
        longFrames: [...game.profiler.longFrames()],
      };
      return JSON.parse(JSON.stringify(snapshot));
    },
    platform() {
      host.assertUsable("__toyart.platform()");
      return { ...game.platform.capabilities };
    },
    loseDevice() {
      try {
        host.assertUsable("__toyart.loseDevice()");
      } catch (error) {
        return Promise.reject(error);
      }
      const seams = renderer?.engineSeams;
      if (seams === undefined) return Promise.resolve({ restored: false, ms: 0 });
      return seams.simulateDeviceLoss().then(({ restored, ms }) => ({ restored, ms }));
    },
  };
}
