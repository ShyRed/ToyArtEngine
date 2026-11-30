/**
 * The minimum tool versions a Game needs (DEV-21) and a version comparison. A committed copy of the
 * engine repository's `tools/toolchain/versions.ts`; do not edit it here (an engine upgrade
 * replaces it). Relative imports and Deno built-ins only.
 *
 * @module
 */

/** Oldest Deno that runs the engine's tools and the client build. */
export const MINIMUM_DENO_VERSION = "2.9.5";

/** Oldest .NET SDK that builds the server. */
export const MINIMUM_DOTNET_SDK_VERSION = "11.0.100";

/** `major.minor.patch` and an optional pre-release tag, e.g. "11.0.100-rc.1". */
const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/;

/** Numeric SemVer comparison of `major.minor.patch` (pre-release tags sort before the release). */
export function compareVersions(a: string, b: string): number {
  const left = VERSION.exec(a.trim());
  const right = VERSION.exec(b.trim());
  if (left === null || right === null) {
    throw new Error(`not a version: "${left === null ? a : b}" (expected major.minor.patch)`);
  }
  for (let part = 1; part <= 3; part++) {
    const difference = Number(left[part]) - Number(right[part]);
    if (difference !== 0) return Math.sign(difference);
  }
  const leftTag = left[4];
  const rightTag = right[4];
  if (leftTag === rightTag) return 0;
  if (leftTag === undefined) return 1;
  if (rightTag === undefined) return -1;
  return leftTag < rightTag ? -1 : 1;
}
