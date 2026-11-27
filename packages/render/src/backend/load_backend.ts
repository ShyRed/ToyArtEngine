/**
 * The only entry point that loads three.js: a dynamic `import("three/webgpu")`, so the static
 * import graph of `@toyart/render/mod.ts` (and `@toyart/engine`) never contains three.js.
 *
 * Every other backend file receives the loaded module as a parameter and imports only the types in
 * `three_types.ts`.
 *
 * @module
 */

import type { ThreeModule } from "./three_types.ts";

/** Internal: load the three.js WebGPU build (which also exports the `TSL` namespace). */
export async function loadBackend(): Promise<ThreeModule> {
  const three: unknown = await import("three/webgpu");
  return three as ThreeModule;
}
