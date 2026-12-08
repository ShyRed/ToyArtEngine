/**
 * The pipeline count and the pipelines created since the last warm-up (REN-41; M21 contract
 * §9.2), read into `RenderStats.pipelines` and `RenderStats.pipelinesSinceWarmUp` every Frame.
 *
 * - `live`: render pipelines alive in three's pipeline cache (`renderer._pipelines.caches`, pinned
 *   to three 0.187). On WebGPU each is a `GPURenderPipeline`; on WebGL2 each is a linked program,
 *   so the one number means "pipelines (WebGPU) or programs (WebGL2)". Compute pipelines are not
 *   counted. Allocation-free (`Map.forEach` with a module-level callback).
 * - `sinceWarmUp`: render and compute pipelines created outside every recompile-guard exemption
 *   window (Quality switch, prewarm, capture warm-up, settle windows) since the last warm-up.
 *   In play, anything above 0 is a compile hitch risk.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { visualFidelityErrors } from "../../visual_fidelity_errors.ts";

const log = getLogger("render");

/** The pipeline cache entries read here (three 0.187 `Pipelines.caches` values). */
interface CachedPipeline {
  readonly isComputePipeline?: boolean;
}

/** The private renderer member read here (three 0.187 `Renderer._pipelines`). */
export interface PipelineCacheOwner {
  readonly _pipelines?: { readonly caches?: ReadonlyMap<string, CachedPipeline> } | null;
}

let counted = 0;
function countRenderPipeline(pipeline: CachedPipeline): void {
  if (pipeline.isComputePipeline !== true) counted++;
}

/** Render pipelines alive in `renderer`'s pipeline cache (0 before init). Allocation-free. */
export function livePipelineCount(renderer: PipelineCacheOwner): number {
  const caches = renderer._pipelines?.caches;
  if (caches === undefined) return 0;
  counted = 0;
  caches.forEach(countRenderPipeline);
  return counted;
}

/**
 * TAE2023 after a Level warm-up (§9.2): a warning when the Level's pipeline count exceeds the
 * Quality's `pipelineBudget`, once per Level and Quality. Returns true when it warned.
 */
export class PipelineBudgetCheck {
  readonly #warned = new Set<string>();

  check(level: string, quality: string, pipelines: number, budget: number): boolean {
    if (pipelines <= budget) return false;
    const key = `${level}|${quality}`;
    if (this.#warned.has(key)) return false;
    this.#warned.add(key);
    log.warn(visualFidelityErrors.pipelineBudgetExceeded({ level, quality, pipelines, budget }));
    return true;
  }
}

/** Pipelines created outside the exemption windows, since the last warm-up. */
export class PipelinesSinceWarmUp {
  #outsideExemptions = 0;
  #atWarmUp = 0;

  /** A pipeline was created; `exempt` inside an exemption window. */
  created(exempt: boolean): void {
    if (!exempt) this.#outsideExemptions++;
  }

  /** A warm-up finished: counting starts over. */
  markWarmedUp(): void {
    this.#atWarmUp = this.#outsideExemptions;
  }

  /** Pipelines created outside the exemption windows since the last warm-up. */
  get count(): number {
    return this.#outsideExemptions - this.#atWarmUp;
  }
}
