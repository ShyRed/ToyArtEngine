/**
 * The Renderer's side of Device Loss Recovery (REN-29; M18 contract §9, ADR 0118), eager and small:
 * counts losses (`renderer.deviceLosses`), holds `renderer.recovering`, emits `renderDeviceLost`
 * and `renderDeviceRestored`, and loads the recovery chunk (`renderer_recovery.ts`) on the first
 * loss through the one `import()` below. The browser render Plugin attaches a
 * {@link DeviceLossContext} at start (how to detach the old backend and create a new one).
 *
 * The restore completes when the new backend draws its first Frame ({@link frameDrawn}); a
 * failure (TAE2018, TAE2019) is logged as an error and handed to the engine's listeners.
 *
 * @module
 */

import { getLogger, type ToyArtError, type World } from "@toyart/core";
import "../../device_events.ts";
import type { RendererRecovery } from "./renderer_recovery.ts";

/** `__toyart.loseDevice()` resolves after at most this long (ms). */
export const SIMULATED_LOSS_TIMEOUT_MS = 10_000;

/** What the browser render Plugin provides once its backend started. */
export interface DeviceLossContext {
  readonly world: World;
  /** Stops drawing and disposes the running backend; null when none runs. */
  detach(): { readonly backend: "webgpu" | "webgl2"; readonly canvas: HTMLCanvasElement } | null;
  /** Creates a backend of `backend` kind on `canvas`, warms it up and installs it. */
  create(canvas: HTMLCanvasElement, backend: "webgpu" | "webgl2"): Promise<void>;
  /** Loses the running backend's device on purpose; false when it cannot. */
  simulate(): boolean;
}

/** The result of `__toyart.loseDevice()`. */
export interface SimulatedLossResult {
  readonly restored: boolean;
  readonly ms: number;
}

const log = getLogger("render");

/** Device loss bookkeeping of one Renderer (see the module doc). */
export class DeviceLossCoordinator {
  /** Device losses since start (recovered or not). */
  losses = 0;
  /** True from a loss until the new backend's first Frame (and after a failed recovery). */
  recovering = false;
  readonly #now: () => number;
  #context: DeviceLossContext | null = null;
  #recovery: RendererRecovery | null = null;
  #lostAtMs = 0;
  #awaitingFirstFrame = false;
  readonly #waiters: ((result: SimulatedLossResult) => void)[] = [];
  readonly #failureListeners = new Set<(error: Error) => void>();

  constructor(now: () => number) {
    this.#now = now;
  }

  /** The Plugin's context (null on stop). */
  attach(context: DeviceLossContext | null): void {
    this.#context = context;
  }

  /** A backend reported a loss (§9.2 step 1). */
  lost(reason: string, simulated: boolean, restored: Promise<void> | null): void {
    const context = this.#context;
    this.losses++;
    this.recovering = true;
    this.#awaitingFirstFrame = false;
    this.#lostAtMs = this.#now();
    if (context === null) return;
    context.world.events.emit("renderDeviceLost", { reason: reason.slice(0, 256), simulated });
    import("./renderer_recovery.ts")
      .then((module) => {
        this.#recovery ??= new module.RendererRecovery<HTMLCanvasElement>({
          now: this.#now,
          detach: (signal) => {
            const detached = this.#context?.detach() ?? null;
            return detached === null ? null : { ...detached, restored: signal };
          },
          waitForCanvas: (lostBackend) => module.waitForCanvas(lostBackend),
          create: (canvas, backend) => {
            const current = this.#context;
            if (current === null) return Promise.reject(new Error("the renderer stopped"));
            this.#awaitingFirstFrame = true;
            return current.create(canvas, backend);
          },
          failed: (error) => this.#fail(error),
        });
        return this.#recovery.handleLoss(restored);
      })
      .then((recovered) => {
        if (!recovered && this.recovering && !this.#awaitingFirstFrame) this.#settle(false);
      })
      .catch((cause) => {
        log.error(`device loss recovery did not load: ${String(cause)}`);
        this.#settle(false);
      });
  }

  /** After each drawn Frame: the first one of a new backend completes the restore (§9.2 step 3). */
  frameDrawn(): void {
    if (!this.#awaitingFirstFrame) return;
    this.#awaitingFirstFrame = false;
    this.recovering = false;
    const ms = this.#now() - this.#lostAtMs;
    this.#context?.world.events.emit("renderDeviceRestored", { ms });
    log.info("renderer restored after a device loss", { ms: Math.round(ms) });
    this.#settle(true);
  }

  /** `__toyart.loseDevice()` (§9.4). */
  simulate(): Promise<SimulatedLossResult> {
    const context = this.#context;
    if (context === null || this.recovering) return Promise.resolve({ restored: false, ms: 0 });
    const started = this.#now();
    return new Promise<SimulatedLossResult>((resolve) => {
      let done = false;
      const finish = (result: SimulatedLossResult) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(result);
      };
      const timer = setTimeout(
        () => finish({ restored: false, ms: this.#now() - started }),
        SIMULATED_LOSS_TIMEOUT_MS,
      );
      this.#waiters.push(finish);
      if (!context.simulate()) finish({ restored: false, ms: 0 });
    });
  }

  /** Engine seam: called with TAE2018 or TAE2019. */
  onRecoveryFailed(listener: (error: Error) => void): () => void {
    this.#failureListeners.add(listener);
    return () => this.#failureListeners.delete(listener);
  }

  #fail(error: ToyArtError): void {
    log.error(error);
    this.#awaitingFirstFrame = false;
    for (const listener of [...this.#failureListeners]) {
      try {
        listener(error);
      } catch (cause) {
        log.error(`a recovery failure listener threw: ${String(cause)}`);
      }
    }
    this.#settle(false);
  }

  #settle(restored: boolean): void {
    const ms = this.#now() - this.#lostAtMs;
    for (const resolve of this.#waiters.splice(0)) resolve({ restored, ms });
  }
}
