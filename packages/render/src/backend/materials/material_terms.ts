/**
 * The inputs every M21 material term receives (M21 contract §5, §10, §11): the graph being built,
 * its shared and per-material uniforms. Internal to the toy material graphs.
 *
 * @module
 */

import type { Tsl } from "../three_types.ts";
import type { GraphKey } from "./toy_material.ts";
import type { ToyMaterialUniforms } from "./toy_material_uniforms.ts";
import type { ToySharedUniforms } from "./toy_uniforms.ts";

/** What a material term may read while a toy graph is built. */
export interface MaterialTermContext {
  readonly tsl: Tsl;
  readonly shared: ToySharedUniforms;
  readonly material: ToyMaterialUniforms;
  readonly key: GraphKey;
}
