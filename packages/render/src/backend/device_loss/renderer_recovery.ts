/**
 * Device Loss Recovery (REN-29; M18 contract §9.2, ADR 0118): the lazy chunk the Renderer loads on
 * the first device loss. Per loss it
 *
 * 1. stops drawing and disposes what it can of the old backend (`host.detach`),
 * 2. waits until the canvas can take a new context — WebGPU at once; WebGL2 until
 *    `webglcontextrestored`, or a replacement canvas when the context is not restored within
 *    {@link CONTEXT_RESTORE_TIMEOUT_MS} ({@link waitForCanvas}),
 * 3. creates a new backend with the same backend kind on that canvas, re-runs the Quality warm-up
 *    and installs it (`host.create`); every Entity's object is rebuilt by the normal sync path
 *    from Components and the loaded Assets upload again. The Renderer reports the restore when
 *    the new backend draws its first Frame.
 *
 * More than {@link DEVICE_LOSS_LIMIT} losses within {@link DEVICE_LOSS_WINDOW_MS} fail with TAE2019
 * and a failure while recovering with TAE2018; drawing then stays stopped and `host.failed`
 * reports the error (the engine shows its error Screen). The state machine is pure apart from
 * its host, so `renderer_recovery_test.ts` drives it with a fake backend.
 *
 * @module
 */

import type { ToyArtError } from "@toyart/core";
import { deviceLossErrors } from "./device_loss_errors.ts";

/** At most this many device losses are recovered within {@link DEVICE_LOSS_WINDOW_MS} (TUNED). */
export const DEVICE_LOSS_LIMIT = 3;
/** The window the losses are counted in (ms, TUNED). */
export const DEVICE_LOSS_WINDOW_MS = 60_000;
/** A lost WebGL2 context that is not restored within this time gets a replacement canvas (ms). */
export const CONTEXT_RESTORE_TIMEOUT_MS = 2000;

/** What the old backend leaves behind after `host.detach`. */
export interface LostBackend<C = HTMLCanvasElement> {
  readonly backend: "webgpu" | "webgl2";
  readonly canvas: C;
  /** WebGL2: settles when the canvas fires `webglcontextrestored`; null for WebGPU. */
  readonly restored: Promise<void> | null;
}

/** What the recovery drives (the browser render Plugin; tests use a fake). */
export interface RecoveryHost<C = HTMLCanvasElement> {
  /** The time in ms (the loss window's clock). */
  now(): number;
  /**
   * Stops drawing and disposes the old backend (errors swallowed); null when there is nothing to
   * recover (the Renderer stopped). `restored` is the loss's context-restored signal.
   */
  detach(restored: Promise<void> | null): LostBackend<C> | null;
  /** The canvas the new backend draws to (step 2). */
  waitForCanvas(lost: LostBackend<C>): Promise<C>;
  /** Creates, warms up and installs the new backend (step 3); rejects on failure. */
  create(canvas: C, backend: "webgpu" | "webgl2"): Promise<void>;
  /** TAE2018 or TAE2019: drawing stays stopped; the host logs it and tells the engine. */
  failed(error: ToyArtError): void;
}

/** Where a {@link RendererRecovery} is. */
export type RecoveryState = "idle" | "recovering" | "failed";

/** The recovery state machine of one Renderer (see the module doc). */
export class RendererRecovery<C = HTMLCanvasElement> {
  readonly #host: RecoveryHost<C>;
  /** Times (ms) of the losses within the window. */
  readonly #losses: number[] = [];
  #state: RecoveryState = "idle";
  #running: Promise<boolean> | null = null;
  /**
   * A loss joined the running recovery: the backend it is creating (or just created) may be the
   * lost one, so the recovery starts over once `create` settles. Holds that loss's restore signal.
   */
  #lostAgain: { readonly restored: Promise<void> | null } | null = null;

  constructor(host: RecoveryHost<C>) {
    this.#host = host;
  }

  get state(): RecoveryState {
    return this.#state;
  }

  /**
   * A device loss: recovers, or fails with TAE2019 when it is one too many. Resolves true when a
   * new backend is installed, false when the recovery failed or there was nothing to recover. A
   * loss while a recovery runs is counted and joins it: that recovery detaches what it created and
   * starts over (a new backend can be lost before it is installed, and prewarm does not reject on
   * a lost WebGPU device).
   */
  handleLoss(restored: Promise<void> | null = null): Promise<boolean> {
    if (this.#state === "failed") return Promise.resolve(false);
    const now = this.#host.now();
    const losses = this.#losses;
    losses.push(now);
    while (losses.length > 0 && now - losses[0] >= DEVICE_LOSS_WINDOW_MS) losses.shift();
    if (losses.length > DEVICE_LOSS_LIMIT) {
      this.#state = "failed";
      this.#host.detach(restored);
      this.#host.failed(
        deviceLossErrors.deviceLostTooOften({
          losses: losses.length,
          windowS: DEVICE_LOSS_WINDOW_MS / 1000,
        }),
      );
      return Promise.resolve(false);
    }
    if (this.#running !== null && this.#state === "recovering") {
      this.#lostAgain = { restored };
      return this.#running;
    }
    const running = this.#recover(restored);
    this.#running = running;
    running.finally(() => {
      if (this.#running === running) this.#running = null;
    });
    return running;
  }

  async #recover(restored: Promise<void> | null): Promise<boolean> {
    const host = this.#host;
    this.#state = "recovering";
    this.#lostAgain = null;
    let signal = restored;
    for (;;) {
      const lost = host.detach(signal);
      if (lost === null) {
        this.#state = "idle";
        return false;
      }
      try {
        const canvas = await host.waitForCanvas(lost);
        await host.create(canvas, lost.backend);
      } catch (cause) {
        if (this.state === "failed") return false; // TAE2019 already reported meanwhile
        this.#state = "failed";
        host.failed(deviceLossErrors.recoveryFailed({ backend: lost.backend, cause }));
        return false;
      }
      if (this.state === "failed") return false;
      const again = this.#takeLostAgain();
      if (again === null) break;
      // The new backend was lost while it was being created: detach it and create another.
      signal = again.restored;
    }
    this.#state = "idle";
    return true;
  }

  /** The loss that joined the running recovery since the last call, if any. */
  #takeLostAgain(): { readonly restored: Promise<void> | null } | null {
    const again = this.#lostAgain;
    this.#lostAgain = null;
    return again;
  }
}

/**
 * Step 2 in the browser: WebGPU reuses the canvas; WebGL2 waits for the restore signal and, when
 * it does not come within `timeoutMs`, replaces the canvas by an attribute-equal clone (same
 * place in the DOM, same style; a canvas whose context is lost cannot take another one).
 *
 * Implementation note (render): §9.2 — input devices attached to the old canvas (pointer, touch)
 * do not move to a replacement canvas by themselves; the engine re-reads `renderer.canvas`.
 */
export async function waitForCanvas(
  lost: LostBackend<HTMLCanvasElement>,
  timeoutMs = CONTEXT_RESTORE_TIMEOUT_MS,
): Promise<HTMLCanvasElement> {
  if (lost.backend === "webgpu" || lost.restored === null) return lost.canvas;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const restored = await Promise.race([
    lost.restored.then(() => true),
    new Promise<boolean>((resolve) => timer = setTimeout(() => resolve(false), timeoutMs)),
  ]);
  clearTimeout(timer);
  if (restored) return lost.canvas;
  const replacement = lost.canvas.cloneNode(false) as HTMLCanvasElement;
  lost.canvas.replaceWith(replacement);
  return replacement;
}
