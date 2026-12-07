/**
 * `deno run --allow-read tools/release/check_packages.ts <dir> [--version <v>]` (DIST-04, DIST-07,
 * M17 contract §12.1): checks that a folder of packed `.nupkg` files is one lockstep release:
 * exactly the five ToyArtEngine packages, each once, all with one version (equal to `--version`
 * when given), each with a README and the MIT license expression in its nuspec, and the build files
 * every Game imports (`RELEASE_BUILD_FILES`). Anything else is
 * TAE9714 listing every problem. Runs in the CI `dotnet` job after `dotnet pack` and in the release
 * workflow. Symbol packages (`.snupkg`) are ignored.
 *
 * @module
 */

import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { listZipEntries, readZipEntry } from "./zip_reader.ts";

/** The five package ids of a release, in the order problems are reported. */
export const RELEASE_PACKAGE_IDS = [
  "ToyArtEngine.Server",
  "ToyArtEngine.Protocol",
  "ToyArtEngine.Client",
  "ToyArtEngine.Templates",
  "ToyArtEngine.Testing",
] as const;

/**
 * The MSBuild files a package must carry, by package id: NuGet imports them into every project
 * that references the package, directly or through another package (`buildTransitive/`).
 */
export const RELEASE_BUILD_FILES: Readonly<Record<string, readonly string[]>> = {
  "ToyArtEngine.Protocol": ["buildTransitive/ToyArtEngine.Protocol.targets"],
  "ToyArtEngine.Client": ["buildTransitive/ToyArtEngine.Client.targets"],
};

/** The license expression every package carries. */
export const RELEASE_LICENSE = "MIT";

/** What a package's nuspec (and its file list) says, as far as the checks need it. */
export interface PackageInfo {
  /** The `.nupkg` file name. */
  readonly file: string;
  readonly id: string | null;
  readonly version: string | null;
  /** `<license type="expression">` value, or null. */
  readonly license: string | null;
  /** `<readme>` path inside the package, or null. */
  readonly readme: string | null;
  /** Every entry name of the package. */
  readonly entries: readonly string[];
}

/** The text of the first `<tag ...>value</tag>` in `xml` (the attributes must contain `attribute`). */
function elementText(xml: string, tag: string, attribute = ""): string | null {
  const pattern = new RegExp(`<${tag}(\\s[^>]*)?>([^<]*)</${tag}>`, "g");
  for (const match of xml.matchAll(pattern)) {
    if ((match[1] ?? "").includes(attribute)) return match[2].trim();
  }
  return null;
}

/** Reads the nuspec fields of a package from its manifest text and entry names. */
export function packageInfoFromNuspec(
  file: string,
  nuspec: string,
  entries: readonly string[],
): PackageInfo {
  const metadata = /<metadata[^>]*>([\s\S]*?)<\/metadata>/.exec(nuspec)?.[1] ?? "";
  return {
    file,
    id: elementText(metadata, "id"),
    version: elementText(metadata, "version"),
    license: elementText(metadata, "license", 'type="expression"'),
    readme: elementText(metadata, "readme"),
    entries,
  };
}

/** Every problem of the package set `packages`; `version` is the expected version, if any. */
export function packageSetProblems(
  packages: readonly PackageInfo[],
  version: string | null,
): string[] {
  const problems: string[] = [];
  const known = new Set<string>(RELEASE_PACKAGE_IDS);
  for (const id of RELEASE_PACKAGE_IDS) {
    const count = packages.filter((info) => info.id === id).length;
    if (count === 0) problems.push(`${id} is missing`);
    if (count > 1) problems.push(`${id} is there ${count} times`);
  }
  for (const info of packages) {
    const label = info.file;
    if (info.id === null || info.version === null) {
      problems.push(`${label}: the nuspec has no id or version`);
      continue;
    }
    if (!known.has(info.id)) problems.push(`${label}: ${info.id} is not a release package`);
    if (info.file.toLowerCase() !== `${info.id}.${info.version}.nupkg`.toLowerCase()) {
      problems.push(`${label}: the file name does not match ${info.id} ${info.version}`);
    }
    if (info.license !== RELEASE_LICENSE) {
      problems.push(
        `${label}: the license expression is ${info.license ?? "missing"}, not ${RELEASE_LICENSE}`,
      );
    }
    if (info.readme === null) {
      problems.push(`${label}: the nuspec names no readme`);
    } else if (!info.entries.includes(info.readme.replaceAll("\\", "/"))) {
      problems.push(`${label}: the readme ${info.readme} is not in the package`);
    }
    for (const buildFile of RELEASE_BUILD_FILES[info.id] ?? []) {
      if (!info.entries.includes(buildFile)) {
        problems.push(`${label}: ${buildFile} is not in the package`);
      }
    }
  }
  const versions = [
    ...new Set(packages.flatMap((info) => info.version === null ? [] : [info.version])),
  ];
  if (versions.length > 1) {
    problems.push(`the packages have different versions: ${versions.join(", ")}`);
  }
  if (version !== null && versions.some((found) => found !== version)) {
    problems.push(`expected version ${version}, found ${versions.join(", ") || "none"}`);
  }
  return problems;
}

/** Reads one `.nupkg`: its root `*.nuspec` and its entry names. */
export async function readPackageInfo(path: string, file: string): Promise<PackageInfo> {
  const bytes = await Deno.readFile(path);
  const entries = listZipEntries(bytes);
  const manifest = entries.find((entry) =>
    !entry.name.includes("/") && entry.name.endsWith(".nuspec")
  );
  if (manifest === undefined) {
    return { file, id: null, version: null, license: null, readme: null, entries: [] };
  }
  const nuspec = new TextDecoder().decode(await readZipEntry(bytes, manifest));
  return packageInfoFromNuspec(file, nuspec, entries.map((entry) => entry.name));
}

/** Checks the `.nupkg` files in `dir`; throws TAE9714 with every problem. */
export async function checkPackages(dir: string, version: string | null): Promise<PackageInfo[]> {
  const packages: PackageInfo[] = [];
  for await (const entry of Deno.readDir(dir)) {
    if (entry.isFile && entry.name.endsWith(".nupkg")) {
      packages.push(await readPackageInfo(`${dir}/${entry.name}`, entry.name));
    }
  }
  packages.sort((a, b) => a.file.localeCompare(b.file));
  const problems = packageSetProblems(packages, version);
  if (problems.length > 0) throw toolchainErrors.packagesNotLockstep({ dir, problems });
  return packages;
}

const USAGE = "usage: check_packages.ts <dir> [--version <v>]";

/** Parses `<dir> [--version <v>]` (`--version=<v>` also works). */
export function parseCheckPackagesArguments(
  args: readonly string[],
): { dir: string; version: string | null } {
  let dir: string | null = null;
  let version: string | null = null;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--version") {
      version = args[++index] ?? "";
      if (version === "") throw new Error(`--version needs a value; ${USAGE}`);
    } else if (arg.startsWith("--version=")) {
      version = arg.slice("--version=".length);
      if (version === "") throw new Error(`--version needs a value; ${USAGE}`);
    } else if (arg.startsWith("-")) {
      throw new Error(`unknown option ${arg}; ${USAGE}`);
    } else if (dir === null) {
      dir = arg;
    } else {
      throw new Error(`unexpected argument ${JSON.stringify(arg)}; ${USAGE}`);
    }
  }
  if (dir === null) throw new Error(USAGE);
  return { dir, version };
}

async function main(args: readonly string[]): Promise<number> {
  try {
    const { dir, version } = parseCheckPackagesArguments(args);
    const packages = await checkPackages(dir, version);
    console.log(
      `check_packages: ${packages.length} lockstep packages at ${packages[0].version} in ${dir}`,
    );
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) Deno.exit(await main(Deno.args));
