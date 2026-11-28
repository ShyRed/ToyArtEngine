/**
 * Settle windows of the recompile guard (M03 contract §8.6): Frames over which the guard exemption
 * stays open because three.js 0.187 legitimately builds again, never because of style:
 *
 * - start-up and after a Quality switch: the first canvas Frames build the pipeline's final quad
 *   in the canvas context, and that build sets up its effect nodes again, which rebuild their own
 *   quads once; the scene background's graph settles over its first builds (warm_up.ts);
 * - a drawing-buffer resize (canvas size, pixel ratio): every post pass that samples a resized
 *   pass texture builds its size variant once.
 *
 * @module
 */

import { WARM_UP_RENDERS } from "./quality/warm_up.ts";
import type { RenderCountersApi } from "./seams.ts";
import type { Vector2, WebGPURenderer } from "./three_types.ts";

/** The settle window state of one backend. */
export class SettleWindow {
  readonly #counters: Pick<RenderCountersApi, "beginQualitySwitch" | "endQualitySwitch">;
  readonly #size: Vector2;
  #frames = 0;
  #width = -1;
  #height = -1;

  constructor(
    counters: Pick<RenderCountersApi, "beginQualitySwitch" | "endQualitySwitch">,
    scratch: Vector2,
  ) {
    this.#counters = counters;
    this.#size = scratch;
  }

  /** True while the window is open. */
  get open(): boolean {
    return this.#frames > 0;
  }

  /** Opens (or extends) a window of {@link WARM_UP_RENDERS} drawn Frames. */
  begin(): void {
    if (this.#frames === 0) this.#counters.beginQualitySwitch();
    this.#frames = WARM_UP_RENDERS;
  }

  /** Before a Frame renders: a changed drawing-buffer size opens a window. Allocation-free. */
  checkSize(renderer: Pick<WebGPURenderer, "getDrawingBufferSize">): void {
    const size = renderer.getDrawingBufferSize(this.#size);
    if (size.x === this.#width && size.y === this.#height) return;
    if (this.#width !== -1) this.begin();
    this.#width = size.x;
    this.#height = size.y;
  }

  /** After a Frame rendered: counts the window down and closes the exemption at its end. */
  frameDrawn(): void {
    if (this.#frames > 0 && --this.#frames === 0) this.#counters.endQualitySwitch();
  }
}
