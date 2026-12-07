/**
 * The device loss watcher (REN-29; M18 contract §9.2, §9.4, ADR 0118): reports a lost WebGPU device
 * (`device.lost` with a reason other than `"destroyed"`, or any reason after a simulated loss) or a
 * lost WebGL2 context (`webglcontextlost`, whose default is prevented so the context can be
 * restored), logging TAE2006 as a warning. `simulate()` is `__toyart.loseDevice()`'s GPU side:
 * WebGPU destroys the device with the loss marked simulated; WebGL2 calls
 * `WEBGL_lose_context.loseContext()` and `restoreContext()` {@link SIMULATED_RESTORE_MS} later.
 *
 * It replaces M03's `watchRendererLoss`, which only logged. Part of the lazy backend chunk.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { renderErrors } from "../../render_errors.ts";
import type { WebGPURenderer } from "../three_types.ts";

/** A simulated WebGL2 loss restores the context this long after losing it (ms). */
export const SIMULATED_RESTORE_MS = 100;

/** The watch of one renderer. */
export interface DeviceLossWatcher {
  /** Stops reporting (call before disposing the renderer on purpose). */
  stop(): void;
  /** Loses the device or context on purpose; false when the backend cannot (no extension). */
  simulate(): boolean;
}

/** The renderer members the watcher reads (three 0.187 backends). */
interface LossRenderer {
  /** three's device lost callback; its default logs a console error (§9.1: TAE2006 is a warning). */
  onDeviceLost: (info: unknown) => void;
  /** three skips rendering while this is true (what its default callback sets). */
  _isDeviceLost: boolean;
  readonly backend: {
    readonly device?: {
      readonly lost?: Promise<{ readonly reason?: string; readonly message?: string }>;
      destroy?(): void;
    };
    /** WebGL2 backend: the context. */
    readonly gl?: { getExtension(name: string): unknown };
  };
}

interface LoseContextExtension {
  loseContext(): void;
  restoreContext(): void;
}

const log = getLogger("render");

/**
 * Watches `renderer` (drawing into `canvas`) for a loss and calls `onLost` once per loss; for a
 * WebGL2 context `restored` settles when the canvas fires `webglcontextrestored` (null for WebGPU).
 */
export function watchDeviceLoss(
  renderer: WebGPURenderer,
  canvas: Pick<HTMLCanvasElement, "addEventListener" | "removeEventListener">,
  backend: "webgpu" | "webgl2",
  onLost: (reason: string, simulated: boolean, restored: Promise<void> | null) => void,
): DeviceLossWatcher {
  const target = renderer as unknown as LossRenderer;
  let watching = true;
  let simulated = false;
  let reported = false;
  // The watcher logs the loss (TAE2006, a warning: it is recovered), so three's default callback,
  // which logs it as a console error, is replaced by one that only stops three's drawing.
  const threeOnDeviceLost = target.onDeviceLost;
  target.onDeviceLost = () => {
    target._isDeviceLost = true;
  };
  const report = (reason: string, restored: Promise<void> | null) => {
    if (!watching || reported) return;
    reported = true;
    log.warn(renderErrors.rendererLost({ backend, reason }));
    onLost(reason, simulated, restored);
  };
  const device = target.backend.device;
  const lost = device?.lost;
  if (typeof lost?.then === "function") {
    lost.then((info) => {
      if (info.reason !== "destroyed" || simulated) {
        report(info.message || info.reason || "unknown reason", null);
      }
    });
  }
  const onContextLost = (event: Event) => {
    event.preventDefault(); // allows a later webglcontextrestored
    // Listen for the restore now: a simulated loss restores 100 ms later, before the lazy
    // recovery chunk may have loaded.
    const restored = new Promise<void>((resolve) =>
      canvas.addEventListener("webglcontextrestored", () => resolve(), { once: true })
    );
    report("webglcontextlost", restored);
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  return {
    stop() {
      watching = false;
      target.onDeviceLost = threeOnDeviceLost;
      canvas.removeEventListener("webglcontextlost", onContextLost);
    },
    simulate() {
      if (!watching || reported) return false;
      if (backend === "webgpu") {
        if (typeof device?.destroy !== "function") return false;
        simulated = true;
        device.destroy();
        return true;
      }
      const extension = target.backend.gl?.getExtension("WEBGL_lose_context") as
        | LoseContextExtension
        | null
        | undefined;
      if (extension === null || extension === undefined) return false;
      simulated = true;
      extension.loseContext();
      setTimeout(() => extension.restoreContext(), SIMULATED_RESTORE_MS);
      return true;
    },
  };
}
