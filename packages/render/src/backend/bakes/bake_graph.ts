/**
 * One Bake Recipe as a full-screen quad material (M21 §11.2): the recipe graph of
 * `bake_recipes/` over the quad's uv, encoded as R albedo variation, G/B the height gradient and
 * A cavity. One material per recipe and backend, built once; every bake of that recipe only
 * writes its uniforms (seed, params, cells per tile, pixel size), so baking never builds a node
 * after the first use (invariant I2).
 *
 * The gradient is the screen-space derivative of the height (one texel per pixel), scaled by the
 * pixel size and the cells per tile into a slope of about ±1 across a feature.
 *
 * @module
 */

import type { BakeRecipeId } from "@toyart/procgen";
import type { ThreeModule, TslNode, TslUniform } from "../three_types.ts";
import type { BakeUniformValues } from "./bake_params.ts";
import { markRenderKind } from "../passes/render_pass_tags.ts";
import { BAKE_RECIPE_GRAPHS } from "./bake_recipes/bake_recipe_graphs.ts";

/** Height slope (per uv, divided by the cells per tile) that maps to a full normal tilt. */
const SLOPE_PER_CELL = 4;

/** The three members a bake quad needs (absent in recording stand-ins). */
export interface BakeQuadThree {
  readonly QuadMesh?: new (material: unknown) => {
    readonly userData: Record<string, unknown>;
    render(renderer: unknown): void;
  };
  readonly NodeMaterial?: new () => BakeQuadMaterial;
}

/** The quad's material as this module configures it. */
export interface BakeQuadMaterial {
  fragmentNode: unknown;
  toneMapped: boolean;
  name: string;
  dispose(): void;
}

/** One recipe's quad, material and uniforms. */
export interface BakeQuad {
  readonly recipe: BakeRecipeId;
  readonly material: BakeQuadMaterial;
  readonly quad: { render(renderer: unknown): void };
  /** Writes the uniforms of one bake of `sizePx` pixels. */
  set(values: BakeUniformValues, sizePx: number): void;
}

/** Builds the quad of `recipe`, or null when the three module has no `QuadMesh`. */
export function createBakeQuad(three: ThreeModule, recipe: BakeRecipeId): BakeQuad | null {
  const t = three as unknown as BakeQuadThree;
  if (t.QuadMesh === undefined || t.NodeMaterial === undefined) return null;
  const tsl = three.TSL;
  const { abs, dFdx, dFdy, uniform, uv, vec4 } = tsl;
  const seed = uniform(0) as TslUniform<number>;
  const a = uniform(0) as TslUniform<number>;
  const b = uniform(0) as TslUniform<number>;
  const features = uniform(1) as TslUniform<number>;
  const slopeScale = uniform(1) as TslUniform<number>; // sizePx / (features × SLOPE_PER_CELL)
  const output = BAKE_RECIPE_GRAPHS[recipe]({ tsl, uv: uv(), seed, a, b, features });
  const height = output.height.clamp(0, 1);
  const encode = (slope: TslNode) => slope.mul(slopeScale).mul(-0.5).add(0.5).clamp(0, 1);
  const material = new t.NodeMaterial();
  material.fragmentNode = vec4(
    output.albedo.mul(0.5).add(0.5).clamp(0, 1),
    encode(dFdx(height)),
    encode(dFdy(height)),
    abs(output.cavity).clamp(0, 1),
  );
  material.toneMapped = false;
  material.name = `bake:${recipe}`;
  const quad = new t.QuadMesh(material);
  markRenderKind(quad, "bake"); // M24 §4.2: Texture Bakes
  return {
    recipe,
    material,
    quad,
    set(values, sizePx) {
      seed.value = values.seed;
      a.value = values.a;
      b.value = values.b;
      features.value = values.features;
      slopeScale.value = sizePx / (values.features * SLOPE_PER_CELL);
    },
  };
}
