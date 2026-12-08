/**
 * The environment light's GPU state (REN-33; M21 contract §5, ADR 0124): one set per three.js
 * module (so per backend), created by whichever user needs it first (the toy lighting model while
 * the first material builds, or the environment member) and shared by all.
 *
 * - `sh`: 9 vec3 uniforms, the probe premultiplied for the bare polynomial (`shShaderCoefficients`).
 * - `diffuseWeight`, `reflectionWeight`: `lighting.environment.intensity/.reflection × weight`.
 * - `pmrem`: the **one** persistent PMREM render target. Regenerating renders into it again, so
 *   its texture never changes identity and no graph that samples it ever rebuilds (I2).
 *
 * - Implementation note (stream L, §0.1 check on three 0.187): `PMREMGenerator.fromCubemap(cube,
 *   renderTarget)` and `fromScene(..., { renderTarget })` render into a passed target and never
 *   allocate a new one, and a `pmremTexture(texture)` node whose texture has `isPMREMTexture`
 *   samples it directly (no generator, no rebuild). The PMREM face size is at least 256 in three
 *   0.187 (`MIN_SIZE`), so `environmentMapSize` sizes the sky cube that is rendered and filtered,
 *   while the PMREM target stays 256 px per face.
 *
 * @module
 */

import type { ThreeModule, TslNode, TslUniform, Vector3 } from "../three_types.ts";

/** PMREM face size (three 0.187's minimum). */
export const ENVIRONMENT_PMREM_SIZE = 256;
/** three 0.187 `PMREMGenerator` LOD_MIN: the smallest prefiltered mip is 2^3 px. */
const PMREM_LOD_MIN = 3;

/** A cube render target (three 0.187 `CubeRenderTarget`, the members used here). */
export interface CubeRenderTargetLike {
  readonly width: number;
  readonly texture: {
    name: string;
    isPMREMTexture?: boolean;
    readonly mipmaps: { width: number; height: number }[];
  };
  dispose(): void;
}

/** The three.js members the environment light uses beyond `ThreeModule` (three 0.187). */
export interface EnvironmentThreeMembers {
  readonly CubeRenderTarget: new (
    size: number,
    options: Readonly<Record<string, unknown>>,
  ) => CubeRenderTargetLike;
  readonly HalfFloatType: number;
  readonly LinearMipmapLinearFilter: number;
  readonly TSL: {
    pmremTexture(texture: unknown, uv?: TslNode, level?: TslNode | number): TslNode;
    readonly reflectVector: TslNode;
  };
}

/** The shared environment state of one three.js module. */
export interface EnvironmentUniforms {
  /** Premultiplied probe coefficients (see the module doc). */
  readonly sh: readonly TslUniform<Vector3>[];
  /** `lighting.environment.intensity × renderer.environment.weight` (0 = today's hemisphere). */
  readonly diffuseWeight: TslUniform<number>;
  /**
   * `lighting.environment.reflection × renderer.environment.weight`, 0 until the first map exists
   * or after a failed regeneration (TAE2021).
   */
  readonly reflectionWeight: TslUniform<number>;
  /** The persistent PMREM target the map regenerates into. */
  readonly pmrem: CubeRenderTargetLike;
}

const byModule = new WeakMap<object, EnvironmentUniforms>();

/** The environment state of `three` (created on the first call). */
export function environmentUniformsOf(three: ThreeModule): EnvironmentUniforms {
  const key = three.TSL as object;
  let uniforms = byModule.get(key);
  if (uniforms === undefined) {
    uniforms = createEnvironmentUniforms(three);
    byModule.set(key, uniforms);
  }
  return uniforms;
}

/** `three` with the environment members typed (they exist in three 0.187's `three/webgpu`). */
export function environmentThree(three: ThreeModule): ThreeModule & EnvironmentThreeMembers {
  return three as ThreeModule & EnvironmentThreeMembers;
}

function createEnvironmentUniforms(three: ThreeModule): EnvironmentUniforms {
  const env = environmentThree(three);
  const tsl = three.TSL;
  const vectorUniform = env.TSL.uniform as unknown as (value: Vector3) => TslUniform<Vector3>;
  const sh: TslUniform<Vector3>[] = [];
  for (let i = 0; i < 9; i++) {
    sh.push(vectorUniform(new three.Vector3(0, 0, 0)).setName(`toyart_env_sh${i}`));
  }
  return {
    sh,
    diffuseWeight: tsl.uniform(0).setName("toyart_env_diffuseWeight"),
    reflectionWeight: tsl.uniform(0).setName("toyart_env_reflectionWeight"),
    pmrem: createPmremTarget(env),
  };
}

/** A PMREM target laid out like three 0.187's `PMREMGenerator._allocateTarget`. */
function createPmremTarget(env: ThreeModule & EnvironmentThreeMembers): CubeRenderTargetLike {
  const size = ENVIRONMENT_PMREM_SIZE;
  const target = new env.CubeRenderTarget(size, {
    minFilter: env.LinearMipmapLinearFilter,
    generateMipmaps: false,
    type: env.HalfFloatType,
    colorSpace: env.LinearSRGBColorSpace,
    depthBuffer: false,
  });
  const maxLod = Math.log2(size) - PMREM_LOD_MIN;
  for (let lod = 0; lod <= maxLod; lod++) {
    target.texture.mipmaps.push({ width: size >> lod, height: size >> lod });
  }
  target.texture.name = "PMREM";
  target.texture.isPMREMTexture = true;
  return target;
}
