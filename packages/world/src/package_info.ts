/**
 * Static description of `@toyart/world`.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Describes `@toyart/world`: Levels, Prefabs, entity documents, Chunk Keys and World dumps. */
export const worldInfo: PackageInfo = {
  name: "@toyart/world",
  version: "0.0.0",
  dependsOn: ["@toyart/core", "@toyart/assets", "@toyart/style"],
};
