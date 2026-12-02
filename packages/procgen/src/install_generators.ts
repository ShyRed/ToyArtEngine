/**
 * `installGenerators(world)`: the synchronous twin of `loadGenerators` for code that already
 * imports `@toyart/procgen/generators` statically (tests, tools, a Game that ships its generation
 * code eagerly anyway).
 *
 * @module
 */

import type { World } from "@toyart/core";
import { installGeneratorsRuntime } from "./generators_loading.ts";
import * as runtime from "./generators_runtime.ts";

/**
 * Installs the generation code in `world` now, as `loadGenerators(world)` does after its
 * `import()`: the shipped Generators, the shipped Generator Presets, the `recipe` document format
 * and the Generation Pool. Does nothing when it is already installed or the World has no procgen
 * Plugin.
 */
export function installGenerators(world: World): void {
  installGeneratorsRuntime(world, runtime);
}
