/**
 * The page side of platform services of a browser Game (CORE-17, REN-31, PERF-02; M18 contract
 * §4.1, §6, §7), loaded behind `import()` by `start()` (M18 §2.3) and removed by `stop()`: the
 * GPU probe of the Capability Report, the fullscreen and orientation controls, auto-pause on
 * `visibilitychange`, the activity listeners that wake an idle Edit Mode
 * (`frameRate.noteActivity`), and the periodic memory budget check (TAE9050).
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, type TimeControl } from "@toyart/core";
import type { FrameRateController } from "../frame_rate/frame_rate_controller.ts";
import { installAutoPause } from "./auto_pause.ts";
import {
  createMemoryBudgetWatch,
  MEMORY_CHECK_INTERVAL_MS,
  performanceHeapBytes,
} from "./memory_budget.ts";
import type { PlatformControls, PlatformServiceState } from "./platform_service.ts";
import { createFullscreenControl, type FullscreenDom } from "./fullscreen.ts";
import { createOrientationControl } from "./orientation.ts";

import {
  completeCapabilities,
  type GpuEnvironment,
  type GpuProbe,
  probeGpu,
} from "./capabilities.ts";
import type { QualityLevel, Renderer } from "@toyart/render";
import { correctedStartQuality } from "../quality/start_quality.ts";

/** Requests a WebGPU adapter for the Capability Report (never rejects; `capabilities.ts`). */
export function probePageGpu(view: Window): Promise<GpuProbe> {
  return probeGpu(view as unknown as GpuEnvironment);
}

/** What {@link completeStartCapabilities} reads. */
export interface StartCapabilitiesInput {
  readonly platform: PlatformServiceState;
  readonly renderer: Renderer;
  readonly probe: GpuProbe;
  readonly view: Window;
  /** The level createGame picked for `quality: "auto"` (§8.3). */
  readonly predictedQuality: QualityLevel;
}

/**
 * M18 §6, §8.3: merges the GPU probe and the renderer's backend into the Capability Report (logged
 * at debug), then lowers the start Quality when the backend the renderer got calls for less than
 * createGame predicted (only while nothing else chose the level).
 *
 * The correction is requested, not awaited: a Quality switch settles in the `render.quality`
 * system of a Frame, and start() calls this before the Frame loop runs, so awaiting it would hang
 * start() on every browser whose renderer falls back to WebGL2. The first Frames apply it.
 */
export function completeStartCapabilities(input: StartCapabilitiesInput): void {
  const { platform, renderer } = input;
  const capabilities = completeCapabilities(
    platform.capabilities,
    input.probe,
    renderer.backend,
    input.view as unknown as GpuEnvironment,
  );
  platform.completeCapabilities(capabilities);
  getLogger("engine").debug("Capability Report", capabilities);
  const corrected = correctedStartQuality(
    capabilities,
    renderer.quality,
    input.predictedQuality,
    renderer.autoQuality,
  );
  if (corrected === null) return;
  renderer.setQuality(corrected).catch((error) =>
    getLogger("engine").warn(`start Quality correction to ${corrected}: ${String(error)}`)
  );
}

/** What the page side needs of the Game. */
export interface BrowserPlatformHost {
  readonly view: Window;
  /** The element fullscreen applies to (the Game's container). */
  readonly container: HTMLElement;
  readonly platform: PlatformServiceState;
  readonly frameRate: FrameRateController;
  readonly time: TimeControl;
  /** `game.room.status === "offline"`. */
  offline(): boolean;
  /** Emits `pageVisibilityChanged`. */
  emitVisibility(visible: boolean): void;
  /** The Asset registry's texture bytes. */
  textureBytes(): number;
}

/** Input events that count as activity for the idle rule (§7). */
const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "wheel", "keydown", "touchstart"] as const;

/** The fullscreen and orientation controls over `page`; fullscreen entry locks `orientation()`. */
export function createPlatformControls(
  page: FullscreenDom,
  orientationOption: () => "any" | "landscape" | "portrait",
): PlatformControls {
  const orientation = createOrientationControl(() => page);
  const lock = (wanted: "landscape" | "portrait") => orientation.lock(wanted);
  return {
    orientation,
    fullscreen: createFullscreenControl(() => page, orientationOption, lock),
  };
}

/** Attaches the page side; returns the function that removes it. */
export function installBrowserPlatform(host: BrowserPlatformHost): () => void {
  const { view, platform, frameRate } = host;
  const page = {
    document: view.document,
    element: host.container,
    get screen() {
      return view.screen;
    },
    get innerWidth() {
      return view.innerWidth;
    },
    get innerHeight() {
      return view.innerHeight;
    },
  };
  platform.attachControls(createPlatformControls(page, () => platform.orientationOption));
  const stopAutoPause = installAutoPause({
    document: view.document,
    enabled: () => platform.autoPause,
    offline: host.offline,
    hold: (reason) => host.time.hold(reason),
    emitVisibility: host.emitVisibility,
  });
  const onActivity = () => frameRate.noteActivity();
  const listenerOptions = { capture: true, passive: true } as const;
  for (const type of ACTIVITY_EVENTS) view.addEventListener(type, onActivity, listenerOptions);
  const memory = createMemoryBudgetWatch({
    coarsePointer: () => platform.capabilities.coarsePointer,
    heapBytes: performanceHeapBytes,
    textureBytes: host.textureBytes,
  }, getLogger("engine"));
  const timer = view.setInterval(() => memory.check(), MEMORY_CHECK_INTERVAL_MS);
  return () => {
    view.clearInterval(timer);
    for (const type of ACTIVITY_EVENTS) view.removeEventListener(type, onActivity, listenerOptions);
    stopAutoPause();
    platform.attachControls(null);
  };
}
