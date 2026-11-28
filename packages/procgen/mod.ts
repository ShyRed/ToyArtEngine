/**
 * @toyart/procgen: COSMETIC procedural generators that run on the client (often in Web Workers),
 * seeded from critical data.
 *
 * - The Generator contract (PROC-01): `defineGenerator`, the `generators` Resource
 *   (`GeneratorRegistry`) and the Plugin that provides it.
 * - Shipped Generators: `cutoutOutline@1` (Paper Cutout outlines), `scatterPoints@1` (cosmetic
 *   scatter such as felt tufts).
 *
 * Imports only `@toyart/core`; no DOM and no three.js, so Generators can run in Web Workers. See
 * README.md for what this package must not do. The binding API contract is
 * docs/architecture/m03-runtime-api.md §5.
 *
 * @module
 */

export type { Generator, GeneratorDefinition } from "./src/generator.ts";
export { defineGenerator } from "./src/generator.ts";
export type { GeneratorRegistry } from "./src/generator_registry.ts";
export { createGeneratorRegistry } from "./src/generator_registry.ts";
export { createProcgenPlugin, SHIPPED_GENERATORS } from "./src/procgen_plugin.ts";
export { cutoutOutline } from "./src/generators/cutout_outline.ts";
export { scatterPoints } from "./src/generators/scatter_points.ts";
/** The procgen error catalog (TAE79xx), for sibling engine packages and tools. */
export { procgenErrors } from "./src/procgen_errors.ts";
export { procgenInfo } from "./src/package_info.ts";
