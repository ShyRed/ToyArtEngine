/**
 * `deno run --allow-read tools/release/release_version.ts --tag vX.Y.Z[-pre]` (DIST-07, M17
 * contract §12.2): the first step of the release workflow. Parses the tag as SemVer 2.0 (a
 * pre-release part is allowed, build metadata is not), checks that `X.Y.Z` is the lockstep
 * `<VersionPrefix>` of `Directory.Build.props` (TAE9711) and prints the lines the workflow appends
 * to `$GITHUB_OUTPUT`:
 *
 * ```text
 * version=0.1.0-preview.1
 * suffix=preview.1
 * prerelease=true
 * ```
 *
 * `suffix` is passed to `dotnet pack -p:VersionSuffix=<suffix>` (empty for a stable version).
 *
 * @module
 */

import { readVersionPrefix, VERSION_PROPS } from "../toolchain/engine_version.ts";
import { toolchainErrors } from "../toolchain/toolchain_errors.ts";

/** A parsed release version. */
export interface ReleaseVersion {
  /** `X.Y.Z`. */
  readonly core: string;
  /** The pre-release part without its "-" (`preview.1`), or "" for a stable version. */
  readonly suffix: string;
  /** `X.Y.Z` or `X.Y.Z-<suffix>`: the version of every package of the release. */
  readonly version: string;
  readonly prerelease: boolean;
}

/** SemVer 2.0 numeric part: 0 or a number without a leading zero. */
const NUMBER = "(?:0|[1-9]\\d*)";
/** One pre-release identifier: a number without a leading zero, or alphanumerics with a letter or "-". */
const IDENTIFIER = `(?:${NUMBER}|\\d*[A-Za-z-][0-9A-Za-z-]*)`;
const VERSION_PATTERN = new RegExp(
  `^(${NUMBER}\\.${NUMBER}\\.${NUMBER})(?:-(${IDENTIFIER}(?:\\.${IDENTIFIER})*))?$`,
);

/**
 * Parses `X.Y.Z[-pre]` (SemVer 2.0 without build metadata); null when `text` is not one.
 * `parseVersion("0.1.0-preview.1")` → `{ core: "0.1.0", suffix: "preview.1", ... }`.
 */
export function parseVersion(text: string): ReleaseVersion | null {
  const match = VERSION_PATTERN.exec(text);
  if (match === null) return null;
  const suffix = match[2] ?? "";
  return { core: match[1], suffix, version: text, prerelease: suffix !== "" };
}

/**
 * The release version of `tag` (`v` + a version, see {@link parseVersion}), whose `X.Y.Z` must be
 * `versionPrefix`; anything else is TAE9711.
 */
export function releaseVersionFromTag(tag: string, versionPrefix: string): ReleaseVersion {
  const parsed = tag.startsWith("v") ? parseVersion(tag.slice(1)) : null;
  if (parsed === null || parsed.core !== versionPrefix) {
    throw toolchainErrors.releaseTagMismatch({ tag, versionPrefix });
  }
  return parsed;
}

/** The `$GITHUB_OUTPUT` lines for `release`. */
export function githubOutputLines(release: ReleaseVersion): string[] {
  return [
    `version=${release.version}`,
    `suffix=${release.suffix}`,
    `prerelease=${release.prerelease}`,
  ];
}

const USAGE = "usage: release_version.ts --tag vX.Y.Z[-pre]";

/** The value of `--tag <t>` or `--tag=<t>`; a usage error for anything else. */
export function parseReleaseVersionArguments(args: readonly string[]): { tag: string } {
  let tag: string | null = null;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--tag") {
      tag = args[++index] ?? "";
    } else if (arg.startsWith("--tag=")) {
      tag = arg.slice("--tag=".length);
    } else {
      throw new Error(`unexpected argument ${JSON.stringify(arg)}; ${USAGE}`);
    }
  }
  if (tag === null || tag === "") throw new Error(`--tag needs a value; ${USAGE}`);
  return { tag };
}

async function main(args: readonly string[]): Promise<number> {
  try {
    const { tag } = parseReleaseVersionArguments(args);
    const root = new URL("../../", import.meta.url);
    const props = await Deno.readTextFile(new URL(VERSION_PROPS, root));
    const release = releaseVersionFromTag(tag, readVersionPrefix(props));
    console.log(githubOutputLines(release).join("\n"));
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) Deno.exit(await main(Deno.args));
