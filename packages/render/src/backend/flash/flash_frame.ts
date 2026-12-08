/**
 * The per-Frame Screen Flash and Luminance Guard work of the browser backend (A11Y-09; M18
 * contract §13.7): before the post graph renders it writes `flashColor`/`flashAlpha` from the
 * Renderer's flash state and `guardWeight`/`guardCeiling` from the {@link LuminanceGuard}; after it
 * rendered, it starts the graph's probe readback and feeds each arrived measurement to the guard.
 *
 * Uniform writes only (no rebuild, I1). Allocation-free per Frame while no flash shows and the
 * guard rests (I2; a fractional uniform value is boxed while a flash fades or the guard ramps);
 * the flash colour is resolved only when a flash starts or extends (its `revision` changes).
 *
 * @module
 */

import type { ColorRef } from "@toyart/core";
import type { PostUniforms } from "../post/post_uniforms.ts";
import type { LinearColorTarget } from "../color_math.ts";
import { type GuardInput, LuminanceGuard, type MutableFlashStats } from "./flash_guard.ts";
import { type ScreenFlashState, writeFlashAlpha } from "./flash_overlay.ts";
import type { LuminanceProbe } from "./luminance_probe.ts";

/** What the backend reads from the Renderer (the `RendererFacade` implements it). */
export interface FlashSource {
  /** The flash `renderer.flash()` started or extended last. */
  readonly flashState: Readonly<ScreenFlashState>;
  /** `renderer.flashStats`, written by the guard. */
  readonly mutableFlashStats: MutableFlashStats;
  /** Writes the Renderer's real-time clock (ms) into `out.nowMs` (the flash state's time base). */
  readNow(out: Pick<GuardInput, "nowMs">): void;
  /**
   * False while automation turned the Luminance Guard's readback off (`?luminanceGuard=0`, the
   * `setLuminanceReadback` engine seam): no probe readback starts, so the guard measures nothing.
   */
  readonly luminanceReadback: boolean;
}

/** Resolves a flash colour reference to linear sRGB (Palette Slot or hex). */
export type FlashColorResolver = (color: ColorRef, out: LinearColorTarget) => void;

/** The flash and guard driver of one backend (see the module doc). */
export class FlashFrame {
  readonly guard: LuminanceGuard;
  readonly #source: FlashSource;
  readonly #uniforms: Pick<
    PostUniforms,
    "flashColor" | "flashAlpha" | "guardWeight" | "guardCeiling"
  >;
  readonly #resolveColor: FlashColorResolver;
  readonly #clock: GuardInput = { nowMs: 0, inputL: 0, outputL: 0 };
  #revision = -1;

  constructor(
    source: FlashSource,
    uniforms: Pick<PostUniforms, "flashColor" | "flashAlpha" | "guardWeight" | "guardCeiling">,
    resolveColor: FlashColorResolver,
  ) {
    this.#source = source;
    this.#uniforms = uniforms;
    this.#resolveColor = resolveColor;
    this.guard = new LuminanceGuard(source.mutableFlashStats);
  }

  /** Before the graph renders: flash and guard uniforms for this Frame. */
  beforeDraw(): void {
    const clock = this.#clock;
    this.#source.readNow(clock);
    const state = this.#source.flashState;
    const uniforms = this.#uniforms;
    if (state.revision !== this.#revision) {
      this.#revision = state.revision;
      this.#resolveColor(state.color, uniforms.flashColor.value);
    }
    writeFlashAlpha(state, clock, uniforms.flashAlpha);
    const guard = this.guard;
    guard.frame(clock);
    uniforms.guardWeight.value = guard.weight;
    uniforms.guardCeiling.value = guard.ceiling;
  }

  /**
   * After the graph rendered: start the probe's readback and use any measurement that arrived.
   * Nothing while {@link FlashSource.luminanceReadback} is false.
   */
  afterDraw(probe: Pick<LuminanceProbe, "measure" | "fresh" | "sample"> | null): void {
    if (probe === null || !this.#source.luminanceReadback) return;
    probe.measure(this.#clock);
    if (!probe.fresh) return;
    probe.fresh = false;
    this.guard.measure(probe.sample);
  }
}
