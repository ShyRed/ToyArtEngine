/**
 * The minimum tool versions a Game and the engine repo need (DEV-21, M07 §5), in one place.
 *
 * Shipped in the `ToyArtEngine.Client` package under `tools/` and copied into the template's
 * `client/tools/`: this file imports nothing (a Game has no import map for it).
 * `versions_test.ts` keeps `MINIMUM_DENO_VERSION` equal to `ToyArtMinimumDenoVersion` in the
 * Client targets and the CI `deno-version`, and `MINIMUM_DOTNET_SDK_VERSION` equal to
 * `global.json`.
 *
 * @module
 */

/** Lowest Deno version the engine supports (`deno --version`). */
export const MINIMUM_DENO_VERSION = "2.9.5";

/** Lowest .NET SDK version the engine supports (`dotnet --list-sdks`). */
export const MINIMUM_DOTNET_SDK_VERSION = "11.0.100";

/**
 * Numeric SemVer comparison of `major.minor.patch` (pre-release tags sort before the release).
 *
 * Returns a negative number when `a < b`, 0 when equal and a positive number when `a > b`.
 * Missing parts count as 0 (`"2.9"` equals `"2.9.0"`); a leading `v` and build metadata
 * (`+...`) are ignored. Pre-release identifiers compare like SemVer: numeric ones numerically,
 * others as text, numeric before text, and a shorter list of equal identifiers first.
 */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (let i = 0; i < 3; i++) {
    const difference = left.numbers[i] - right.numbers[i];
    if (difference !== 0) return Math.sign(difference);
  }
  return comparePreRelease(left.preRelease, right.preRelease);
}

interface ParsedVersion {
  readonly numbers: readonly [number, number, number];
  readonly preRelease: readonly string[];
}

function parseVersion(text: string): ParsedVersion {
  const withoutBuild = text.trim().replace(/^v/i, "").split("+")[0];
  const dash = withoutBuild.indexOf("-");
  const core = dash === -1 ? withoutBuild : withoutBuild.slice(0, dash);
  const preRelease = dash === -1 ? [] : withoutBuild.slice(dash + 1).split(".");
  const parts = core.split(".").map((part) => Number.parseInt(part, 10));
  const number = (index: number) => Number.isFinite(parts[index]) ? parts[index] : 0;
  return { numbers: [number(0), number(1), number(2)], preRelease };
}

function comparePreRelease(a: readonly string[], b: readonly string[]): number {
  // A release (no pre-release tag) sorts after every pre-release of the same version.
  if (a.length === 0 || b.length === 0) return Math.sign(b.length - a.length);
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const difference = compareIdentifier(a[i], b[i]);
    if (difference !== 0) return difference;
  }
  return Math.sign(a.length - b.length);
}

function compareIdentifier(a: string, b: string): number {
  const aNumeric = /^\d+$/.test(a);
  const bNumeric = /^\d+$/.test(b);
  if (aNumeric && bNumeric) return Math.sign(Number(a) - Number(b));
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}
