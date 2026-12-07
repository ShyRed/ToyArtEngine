/**
 * The Luminance Guard's measurement (A11Y-09; M18 contract §13.7): one tiny quad per post graph
 * samples the scene pass's colour on a {@link PROBE_WIDTH} × {@link PROBE_HEIGHT} grid, applies the
 * Neutral tone map, the Screen Flash and the guard exactly as the graph's uniforms say, and writes
 * each sample's OKLab L before the guard (red) and after it (green) into a small render target. The
 * target is read back asynchronously, at most one readback in flight, so a measurement arrives 1–3
 * Frames after its Frame was drawn; the means go to the {@link LuminanceGuard}.
 *
 * The probe is part of each Quality Preset's graph (built and compiled with it, inside the switch
 * exemption) and is driven by the shared post uniforms only: nothing rebuilds at runtime (I1). It
 * skips the grade, vignette and grain stages, which change the mean far less than an onset.
 * Implementation note (render): §13.7 measures "the output"; the probe measures the tone-mapped
 * scene colour plus the flash, and the guarded value is computed with the graph's own formula.
 *
 * @module
 */

import type { RenderTarget, ThreeModule, WebGPURenderer } from "../three_types.ts";
import type { PostNode, PostTsl } from "../three_types_post.ts";
import { guardLightness, linearToOklabNode } from "../post/grade_stage.ts";
import type { PostUniforms } from "../post/post_uniforms.ts";
import type { GuardInput } from "./flash_guard.ts";

/** Probe grid width (64 RGBA8 texels = 256 bytes per row, so no row padding on WebGPU). */
export const PROBE_WIDTH = 64;
/** Probe grid height. */
export const PROBE_HEIGHT = 4;

/** The three members the probe needs beyond the post types (absent in recording stand-ins). */
interface ProbeThree {
  readonly QuadMesh?: new (material: unknown) => { render(renderer: unknown): void };
  readonly NodeMaterial?: new () => { fragmentNode: unknown; dispose(): void };
  readonly RenderTarget: new (width: number, height: number) => RenderTarget;
}

/** The measurement quad of one post graph (see the module doc). */
export class LuminanceProbe {
  readonly #renderer: WebGPURenderer;
  readonly #target: RenderTarget;
  readonly #material: { fragmentNode: unknown; dispose(): void };
  readonly #quad: { render(renderer: unknown): void };
  /** Real time the Frame in flight was drawn at; NaN when no readback is pending. */
  #pendingFrameMs = NaN;
  #disposed = false;
  /** The latest measurement (refilled in place). */
  readonly sample: GuardInput = { nowMs: 0, inputL: 0, outputL: 0 };
  /** True when {@link sample} holds a measurement nobody consumed yet. */
  fresh = false;
  readonly #onPixels = (data: ArrayBufferView): void => this.#average(data);
  readonly #onFailure = (): void => {
    this.#pendingFrameMs = NaN;
  };

  private constructor(
    renderer: WebGPURenderer,
    target: RenderTarget,
    material: { fragmentNode: unknown; dispose(): void },
    quad: { render(renderer: unknown): void },
  ) {
    this.#renderer = renderer;
    this.#target = target;
    this.#material = material;
    this.#quad = quad;
  }

  /**
   * The probe of a graph whose scene colour is `sceneColor`, or null when the three module has no
   * `QuadMesh` (recording stand-ins in unit tests).
   */
  static create(
    three: ThreeModule,
    renderer: WebGPURenderer,
    sceneColor: PostNode,
    uniforms: PostUniforms,
  ): LuminanceProbe | null {
    const probeThree = three as unknown as ProbeThree;
    if (probeThree.QuadMesh === undefined || probeThree.NodeMaterial === undefined) return null;
    const tsl = three.TSL as unknown as PostTsl;
    const mapped = tsl.neutralToneMapping(sceneColor.rgb, 1);
    const flashed = tsl.mix(mapped, uniforms.flashColor, uniforms.flashAlpha);
    const inputL = linearToOklabNode(tsl, tsl.max(flashed, tsl.vec3(0, 0, 0))).x.saturate();
    const outputL = guardLightness(tsl, inputL, uniforms);
    const material = new probeThree.NodeMaterial();
    material.fragmentNode = tsl.vec4(inputL, outputL, 0, 1);
    const target = new probeThree.RenderTarget(PROBE_WIDTH, PROBE_HEIGHT);
    return new LuminanceProbe(renderer, target, material, new probeThree.QuadMesh(material));
  }

  /**
   * After the graph rendered the Frame drawn at `frame.nowMs`: renders the probe quad and starts a
   * readback unless one is in flight.
   */
  measure(frame: Readonly<Pick<GuardInput, "nowMs">>): void {
    if (this.#disposed || this.#pendingFrameMs === this.#pendingFrameMs) return;
    const renderer = this.#renderer;
    this.warmUp();
    this.#pendingFrameMs = frame.nowMs;
    renderer.readRenderTargetPixelsAsync(this.#target, 0, 0, PROBE_WIDTH, PROBE_HEIGHT)
      .then(this.#onPixels, this.#onFailure);
  }

  /** Renders the probe quad without a readback (Quality warm-ups compile it with the graph). */
  warmUp(): void {
    if (this.#disposed) return;
    const renderer = this.#renderer;
    renderer.setRenderTarget(this.#target);
    try {
      this.#quad.render(renderer);
    } finally {
      renderer.setRenderTarget(null);
    }
  }

  dispose(): void {
    this.#disposed = true;
    this.#material.dispose();
    this.#target.dispose();
  }

  /** Means of the red (input L) and green (output L) channels over the grid. */
  #average(data: ArrayBufferView): void {
    const frameMs = this.#pendingFrameMs;
    this.#pendingFrameMs = NaN;
    if (this.#disposed) return;
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const stride = Math.floor(bytes.length / PROBE_HEIGHT);
    if (stride < PROBE_WIDTH * 4) return;
    let input = 0;
    let output = 0;
    for (let row = 0; row < PROBE_HEIGHT; row++) {
      const start = row * stride;
      for (let column = 0; column < PROBE_WIDTH; column++) {
        input += bytes[start + column * 4];
        output += bytes[start + column * 4 + 1];
      }
    }
    const count = PROBE_WIDTH * PROBE_HEIGHT * 255;
    this.sample.nowMs = frameMs;
    this.sample.inputL = input / count;
    this.sample.outputL = output / count;
    this.fresh = true;
  }
}
