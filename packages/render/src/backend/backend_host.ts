/**
 * What the browser backend reads from and reports to the Renderer that owns it (M18): the state
 * that must outlive one backend — a device loss recovery creates a new backend for the same
 * Renderer (§9) — and the engine's inputs. The browser render Plugin's `RendererFacade` implements
 * it; backend tests may omit it (`RenderBackendOptions.host`).
 *
 * @module
 */

import type { FlashSource } from "./flash/flash_frame.ts";
import type { GpuMsSink } from "./gpu_timing.ts";
import type { AdaptiveQualityMemory } from "./quality/adaptive_quality.ts";
import type { DynamicResolutionState } from "./quality/dynamic_resolution.ts";
import type { RenderClock } from "./render_time.ts";

/** The Renderer side of a browser backend (see the module doc). */
export interface BackendHost extends FlashSource {
  /** `renderer.dynamicResolution` (§8.1): `enabled` from settings, the backend writes `scale`. */
  readonly dynamicResolutionState: DynamicResolutionState;
  /** Adaptive Quality's once-per-Game steps (§8.3). */
  readonly adaptiveMemory: AdaptiveQualityMemory;
  /** The frame rate the loop aims at (engine seam, §7); intervals are judged against 1000 / it. */
  readonly targetFps: number;
  /**
   * The target is lowered for a pause, lost focus or idle Edit Mode (§7, reason `paused`,
   * `unfocused` or `idle`): Adaptive Quality counts no step-up headroom against it (§8.3).
   */
  readonly targetRelaxed: boolean;
  /** Since M21 (§16): `renderer.time`, which outlives a backend like the rest of this state. */
  readonly renderTime: RenderClock;
  /** The Simulation profiler when the engine attached one (§5.3). */
  readonly gpuSink: GpuMsSink | null;
  /**
   * The device or context was lost (§9.2); `simulated` for `__toyart.loseDevice()`; `restored`
   * settles when a lost WebGL2 context is restored (null for WebGPU).
   */
  deviceLost(reason: string, simulated: boolean, restored: Promise<void> | null): void;
}
