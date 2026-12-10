/**
 * The environment cube (REN-33; M21 contract §5.2): a sky-only scene rendered into a cube render
 * target of `environmentMapSize` px per face. Its background node is the sky graph of
 * `sky_node.ts` built over the **same** sky uniforms as the visible sky (so it follows the style
 * without a write of its own), except that the gradient is always the world-direction one (the
 * screen-space gradient of Storybook frames the view; it is not light) and clouds are off below
 * `high` (`clouds: false`).
 *
 * The node and the target are built at start and on a Quality switch only (I2).
 *
 * @module
 */

import { markRenderKind } from "../passes/render_pass_tags.ts";
import { buildSkyNode, type SkyUniforms } from "../sky_node.ts";
import type { Scene, ThreeModule, WebGPURenderer } from "../three_types.ts";
import type { PostTsl, PostUniform } from "../three_types_post.ts";
import { type CubeRenderTargetLike, environmentThree } from "./environment_uniforms.ts";

/** A cube camera (three 0.187 `CubeCamera`, the members used here). */
interface CubeCameraLike {
  renderTarget: CubeRenderTargetLike;
  update(renderer: WebGPURenderer, scene: Scene): void;
}

/** The members the cube needs beyond `ThreeModule` (three 0.187 `three/webgpu`). */
interface CubeThreeMembers {
  readonly CubeCamera: new (
    near: number,
    far: number,
    target: CubeRenderTargetLike,
  ) => CubeCameraLike;
}

/** What one Quality asks of the cube. */
export interface EnvironmentCubeQuality {
  /** Face size, px. */
  readonly mapSize: number;
  /** Cloud octaves of the sky graph (the Quality's `skyCloudOctaves`). */
  readonly octaves: number;
  /** Draw clouds into the map (`high` and `ultra`). */
  readonly clouds: boolean;
}

/** The sky-only scene and its cube target (see the module doc). */
export class EnvironmentCube {
  readonly scene: Scene;
  readonly #three: ThreeModule;
  readonly #tsl: PostTsl;
  readonly #sky: SkyUniforms;
  readonly #zero: PostUniform<number>;
  #target: CubeRenderTargetLike | null = null;
  #camera: CubeCameraLike | null = null;
  #size = 0;

  constructor(three: ThreeModule, sky: SkyUniforms) {
    this.#three = three;
    this.#tsl = three.TSL as unknown as PostTsl;
    this.#sky = sky;
    this.#zero = this.#tsl.uniform(0).setName("toyart_env_zero");
    this.scene = new three.Scene();
    this.scene.name = "toyart:environmentSky";
    markRenderKind(this.scene, "environment"); // M24 §4.2
  }

  /** The cube texture of the last {@link render} (null before the first Quality). */
  get texture(): CubeRenderTargetLike["texture"] | null {
    return this.#target?.texture ?? null;
  }

  /** Builds the sky node and (for a new size) the target. Quality switch and start only. */
  applyQuality(quality: Readonly<EnvironmentCubeQuality>): void {
    const uniforms: SkyUniforms = {
      ...this.#sky,
      screenSpace: this.#zero,
      cloudCoverage: quality.clouds ? this.#sky.cloudCoverage : this.#zero,
    };
    this.scene.backgroundNode = buildSkyNode(this.#tsl, uniforms, Math.max(quality.octaves, 1));
    const size = Math.max(16, Math.floor(quality.mapSize));
    if (size === this.#size && this.#target !== null) return;
    this.#target?.dispose();
    const env = environmentThree(this.#three);
    const target = new env.CubeRenderTarget(size, {
      type: env.HalfFloatType,
      colorSpace: env.LinearSRGBColorSpace,
      generateMipmaps: false,
      depthBuffer: false,
    });
    this.#target = target;
    this.#size = size;
    const cube = this.#three as unknown as CubeThreeMembers;
    this.#camera = new cube.CubeCamera(0.1, 10, target);
  }

  /** Renders the six faces (before the Frame's main render, never inside it). */
  render(renderer: WebGPURenderer): void {
    this.#camera?.update(renderer, this.scene);
  }

  dispose(): void {
    this.#target?.dispose();
    this.#target = null;
    this.#camera = null;
    this.#size = 0;
    this.scene.backgroundNode = null;
  }
}
