/**
 * @toyart/core: the foundation every other package builds on.
 *
 * Responsibilities:
 * - ECS `World`: entities are plain objects of serializable component data
 *   (`world.spawn({ transform, mesh, rigidBody })`), queries by component names.
 * - Systems are plain functions run by a scheduler in named phases.
 * - App loop and time: fixed-step accumulator, variable render step, pause/resume.
 * - Typed event bus, math utilities (float64 world positions), seeded RNG.
 * - Plugin and name registry so the editor, saves and the network can refer to
 *   components and systems by name.
 *
 * Core depends on no other `@toyart/*` package, no npm package and not on the DOM.
 *
 * Status: stub. See README.md.
 *
 * @module
 */

/** Static description of an engine package. Placeholder until real features land. */
export interface PackageInfo {
  /** Package name, always `@toyart/<name>`. */
  readonly name: string;
  /** Package version; all packages are versioned in lockstep. */
  readonly version: string;
  /** Other `@toyart/*` packages this package may import. */
  readonly dependsOn: readonly string[];
}

/** Placeholder describing this package until real features land. */
export const coreInfo: PackageInfo = {
  name: "@toyart/core",
  version: "0.0.0",
  dependsOn: [],
};
