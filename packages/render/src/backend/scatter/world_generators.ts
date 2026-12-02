/**
 * The Generator registry render uses for cosmetic shapes (cutout outlines, tuft scatter): the
 * World's `generators` Resource when the procgen Plugin is registered (every engine Game), else the
 * shipped Generators (render tests and Games built without engine).
 *
 * @module
 */

import type { World } from "@toyart/core";
import { createGeneratorRegistry, type GeneratorRegistry } from "@toyart/procgen";
import { SHIPPED_GENERATORS } from "@toyart/procgen/generators";

/** The World's Generators, or a registry of the shipped ones. */
export function generatorsOf(world: World): GeneratorRegistry {
  const registered = world.registry.resources().some((resource) => resource.name === "generators");
  return registered ? world.resource("generators") : createGeneratorRegistry(SHIPPED_GENERATORS);
}
