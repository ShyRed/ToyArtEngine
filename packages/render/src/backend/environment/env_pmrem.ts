/**
 * PMREM filtering of the environment cube (REN-33; M21 contract §5.2, §0.1) into the **one**
 * persistent target of `environment_uniforms.ts`: `PMREMGenerator.fromCubemap(cube, target)`
 * renders into the passed target, so a regeneration never allocates a texture and never rebuilds
 * a material that samples it (see the Implementation note there).
 *
 * @module
 */

import type { ThreeModule, WebGPURenderer } from "../three_types.ts";
import type { CubeRenderTargetLike } from "./environment_uniforms.ts";

/** three 0.187 `PMREMGenerator` (the members used here). */
interface PmremGeneratorLike {
  fromCubemap(cubemap: unknown, renderTarget: CubeRenderTargetLike): CubeRenderTargetLike;
  dispose(): void;
}

interface PmremThreeMembers {
  readonly PMREMGenerator: new (renderer: WebGPURenderer) => PmremGeneratorLike;
}

/** Filters a cube texture into the persistent PMREM target. */
export class EnvironmentPmrem {
  readonly #target: CubeRenderTargetLike;
  readonly #generator: PmremGeneratorLike;

  constructor(three: ThreeModule, renderer: WebGPURenderer, target: CubeRenderTargetLike) {
    this.#target = target;
    this.#generator = new (three as unknown as PmremThreeMembers).PMREMGenerator(renderer);
  }

  /** Prefilters `cube` into the persistent target (returns it; never a new one). */
  filter(cube: unknown): CubeRenderTargetLike {
    const result = this.#generator.fromCubemap(cube, this.#target);
    if (result !== this.#target) {
      throw new Error("PMREMGenerator returned a new render target instead of the persistent one");
    }
    return result;
  }

  /** Disposes the generator's own targets and materials (the persistent target is shared). */
  dispose(): void {
    this.#generator.dispose();
  }
}
