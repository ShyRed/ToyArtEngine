/**
 * Static package descriptions kept from the M00 scaffold.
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

/** Describes `@toyart/core`. */
export const coreInfo: PackageInfo = {
  name: "@toyart/core",
  version: "0.0.0",
  dependsOn: [],
};
