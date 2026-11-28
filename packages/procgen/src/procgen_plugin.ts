/**
 * Plugin "procgen" (M03 contract §5): the `generators` Resource with the shipped Generators plus
 * the Game's own.
 *
 * @module
 */

import { definePlugin, defineResource, type Plugin } from "@toyart/core";
import type { Generator } from "./generator.ts";
import { createGeneratorRegistry, type GeneratorRegistry } from "./generator_registry.ts";
import { cutoutOutline } from "./generators/cutout_outline.ts";
import { scatterPoints } from "./generators/scatter_points.ts";

declare module "@toyart/core" {
  interface ResourceTypes {
    generators: GeneratorRegistry;
  }
}

/** The Generators every registry starts with. */
export const SHIPPED_GENERATORS: readonly Generator[] = [
  cutoutOutline as unknown as Generator,
  scatterPoints as unknown as Generator,
];

/** Plugin "procgen": Resource "generators" holding the shipped Generators plus `generators`. */
export function createProcgenPlugin(
  options?: { readonly generators?: readonly Generator[] },
): Plugin {
  const extra = options?.generators ?? [];
  createGeneratorRegistry([...SHIPPED_GENERATORS, ...extra]); // validate now (TAE7903)
  const generators = defineResource("generators", {
    doc: "Cosmetic Generators by name (PROC-01): register, get, run, list.",
    create: () => createGeneratorRegistry([...SHIPPED_GENERATORS, ...extra]),
  });
  return definePlugin({
    name: "procgen",
    doc: "Cosmetic Generators (PROC-01): named, versioned, pure, worker-safe.",
    resources: [generators],
  });
}
