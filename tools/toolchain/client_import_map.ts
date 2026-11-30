/**
 * Codegen of the Client package's import map (DIST-12, M07 §4.2, §6.4). Writes two files:
 *
 * - `server/src/ToyArtEngine.Client/import-map.json`: the {@link PackageImportMap} Client Sync
 *   applies to a Game's `client/deno.json` (engine exports → `./.toyart/engine/…`, the npm pins
 *   packed engine files import, the JSX compiler options).
 * - `templates/check.deno.json`: the same entries with `@toyart/*` mapped to `../packages/…`, so
 *   `deno task check` type-checks the template client against the repo source.
 *
 * The packed engine files are the ones `ToyArtEngine.Client.csproj` packs: this tool reads the
 * `EngineFile` globs from the csproj, so the two never disagree.
 *
 * Usage: `deno run --allow-read --allow-write tools/toolchain/client_import_map.ts [--check]`
 * (`deno task codegen`; `--check` in `codegen:check` exits 1 when a file is stale).
 *
 * @module
 */

import type { PackageImportMap } from "./client_sync.ts";
import { parseJsonc } from "./jsonc.ts";

/** Repository root (this file lives in `tools/toolchain/`). */
export const REPOSITORY_ROOT: URL = new URL("../../", import.meta.url);

/** Output of the package import map, relative to the repository root. */
export const IMPORT_MAP_OUTPUT = "server/src/ToyArtEngine.Client/import-map.json";

/** Output of the template check config, relative to the repository root. */
export const TEMPLATE_CHECK_CONFIG_OUTPUT = "templates/check.deno.json";

/** The Client package project whose `EngineFile` globs define the packed engine files. */
export const CLIENT_CSPROJ = "server/src/ToyArtEngine.Client/ToyArtEngine.Client.csproj";

/** The template's client folder (a Game's `client/`), relative to the repository root. */
export const TEMPLATE_CLIENT = "templates/content/toyart-game/client/";

/** Root import-map entries every Game needs even when no packed engine file imports them. */
const ALWAYS_INCLUDED = ["vite", "@deno/vite-plugin"] as const;

/** Root entries only tests use; a packed engine file importing one is a bug. */
export const TEST_ONLY_DEPENDENCIES: readonly string[] = ["@std/assert", "playwright"];

/** One packed engine file: its path below `packages/` (forward slashes). */
export type PackedEngineFile = string;

/** The packed engine files: every file under `packages/` matching the csproj `EngineFile` globs. */
export async function listPackedEngineFiles(
  root: URL = REPOSITORY_ROOT,
): Promise<PackedEngineFile[]> {
  const csproj = await Deno.readTextFile(new URL(CLIENT_CSPROJ, root));
  const globs = readEngineFileGlobs(csproj);
  const include = globs.include.map(globToRegExp);
  const exclude = globs.exclude.map(globToRegExp);
  const files: string[] = [];
  for await (const path of walkFiles(new URL("packages/", root), "")) {
    if (include.some((re) => re.test(path)) && !exclude.some((re) => re.test(path))) {
      files.push(path);
    }
  }
  return files.sort();
}

/** The `Include` and `Exclude` globs of the csproj's `EngineFile` item, relative to `packages/`. */
export function readEngineFileGlobs(
  csproj: string,
): { include: string[]; exclude: string[] } {
  const match = /<EngineFile\s+Include="([^"]*)"\s+Exclude="([^"]*)"/.exec(csproj);
  if (match === null) throw new Error(`${CLIENT_CSPROJ} has no <EngineFile Include Exclude> item`);
  const split = (list: string) =>
    list.split(";").map((glob) => glob.trim().replace("$(EngineSourceRoot)", "")).filter(Boolean);
  return { include: split(match[1]), exclude: split(match[2]) };
}

/** An MSBuild-style glob (`**`, `*`, `?`, forward slashes) as an anchored RegExp. */
export function globToRegExp(glob: string): RegExp {
  let source = "";
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    if (glob.startsWith("**/", i)) {
      source += "(?:.*/)?";
      i += 2;
    } else if (glob.startsWith("**", i)) {
      source += ".*";
      i += 1;
    } else if (char === "*") {
      source += "[^/]*";
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`, "i");
}

/** Static and dynamic import specifiers of a module (`from "x"`, `import "x"`, `import("x")`). */
export function importSpecifiers(source: string): string[] {
  const specifiers: string[] = [];
  const patterns = [
    // No quotes, parentheses or semicolons before `from`: stays inside one import/export clause.
    /^\s*(?:import|export)\s[^;"'`()]*?\sfrom\s*["']([^"']+)["']/gm,
    /^\s*import\s*["']([^"']+)["']/gm,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) specifiers.push(match[1]);
  }
  return specifiers;
}

/** The root `deno.json` import-map key a bare specifier resolves through, or null. */
export function rootKeyFor(specifier: string, rootImports: Record<string, string>): string | null {
  if (Object.hasOwn(rootImports, specifier)) return specifier;
  const keys = Object.keys(rootImports)
    .filter((key) => specifier.startsWith(`${key}/`))
    .sort((a, b) => b.length - a.length);
  return keys[0] ?? null;
}

/** Builds the package import map and the template check config from the repository. */
export async function buildClientImportMaps(root: URL = REPOSITORY_ROOT): Promise<{
  importMap: PackageImportMap;
  checkConfig: Record<string, unknown>;
}> {
  const rootConfig = JSON.parse(await Deno.readTextFile(new URL("deno.json", root)));
  const rootImports: Record<string, string> = rootConfig.imports;
  const files = await listPackedEngineFiles(root);
  const packed = new Set(files);

  const engine: Record<string, string> = {};
  const engineForCheck: Record<string, string> = {};
  for (const file of files.filter((path) => /^[^/]+\/deno\.json$/.test(path))) {
    const folder = file.split("/")[0];
    const config = JSON.parse(await Deno.readTextFile(new URL(`packages/${file}`, root)));
    const exports: Record<string, string> = typeof config.exports === "string"
      ? { ".": config.exports }
      : config.exports;
    for (const [subpath, target] of Object.entries(exports)) {
      const key = subpath === "." ? config.name : `${config.name}${subpath.slice(1)}`;
      const relative = `${folder}/${target.replace(/^\.\//, "")}`;
      if (!packed.has(relative)) throw new Error(`${key} exports ${relative}, which is not packed`);
      engine[key] = `./.toyart/engine/${relative}`;
      engineForCheck[key] = `../packages/${relative}`;
    }
  }

  const compilerOptions = {
    jsx: String(rootConfig.compilerOptions.jsx),
    jsxImportSource: String(rootConfig.compilerOptions.jsxImportSource),
  };
  const used = new Set<string>([...ALWAYS_INCLUDED, compilerOptions.jsxImportSource]);
  for (const file of files.filter((path) => /\.tsx?$/.test(path))) {
    const source = await Deno.readTextFile(new URL(`packages/${file}`, root));
    for (const specifier of importSpecifiers(source)) {
      if (!isBareSpecifier(specifier) || specifier.startsWith("@toyart/")) continue;
      const key = rootKeyFor(specifier, rootImports);
      if (key === null) {
        throw new Error(`packages/${file} imports "${specifier}", which the root import map lacks`);
      }
      if (TEST_ONLY_DEPENDENCIES.includes(key)) {
        throw new Error(`packages/${file} is packed but imports the test-only "${key}"`);
      }
      used.add(key);
    }
  }
  const dependencies: Record<string, string> = {};
  for (const key of [...used].sort()) {
    if (!Object.hasOwn(rootImports, key)) throw new Error(`root import map lacks "${key}"`);
    dependencies[key] = rootImports[key];
  }

  const importMap: PackageImportMap = { formatVersion: 1, engine, dependencies, compilerOptions };
  const checkConfig = {
    lock: false,
    imports: {
      ...engineForCheck,
      ...dependencies,
      ...await templateOwnImports(root, engine, dependencies),
    },
    compilerOptions: rootConfig.compilerOptions,
  };
  return { importMap, checkConfig };
}

/**
 * The template client's own (not managed) imports, with relative targets rewritten from
 * `client/` to `templates/`, so a test import such as `@std/assert` resolves in the check.
 */
async function templateOwnImports(
  root: URL,
  engine: Record<string, string>,
  dependencies: Record<string, string>,
): Promise<Record<string, string>> {
  let text: string;
  try {
    text = await Deno.readTextFile(new URL(`${TEMPLATE_CLIENT}deno.json`, root));
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return {};
    throw error;
  }
  const config = parseJsonc(text) as { imports?: Record<string, string> };
  const own: Record<string, string> = {};
  for (const [key, value] of Object.entries(config.imports ?? {})) {
    if (key.startsWith("@toyart/") || Object.hasOwn(dependencies, key) || key in engine) continue;
    own[key] = value.startsWith("./") || value.startsWith("../")
      ? `./content/toyart-game/client/${value.replace(/^\.\//, "")}`
      : value;
  }
  return own;
}

function isBareSpecifier(specifier: string): boolean {
  return !/^(?:\.{1,2}\/|\/|[a-z][a-z0-9+.-]*:)/i.test(specifier);
}

/** Canonical JSON: keys sorted at every level, two-space indent, trailing newline. */
export function canonicalJson(value: unknown): string {
  return `${JSON.stringify(sortKeys(value), null, 2)}\n`;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== "object") return value;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    sorted[key] = sortKeys((value as Record<string, unknown>)[key]);
  }
  return sorted;
}

/** Writes (or with `check` compares) both outputs; returns the paths that were stale. */
export async function syncClientImportMaps(
  options: { readonly check: boolean; readonly root?: URL },
): Promise<string[]> {
  const root = options.root ?? REPOSITORY_ROOT;
  const { importMap, checkConfig } = await buildClientImportMaps(root);
  const outputs: [string, string][] = [
    [IMPORT_MAP_OUTPUT, canonicalJson(importMap)],
    [TEMPLATE_CHECK_CONFIG_OUTPUT, canonicalJson(checkConfig)],
  ];
  const stale: string[] = [];
  for (const [path, text] of outputs) {
    const url = new URL(path, root);
    const current = await Deno.readTextFile(url).catch(() => null);
    if (current === text) continue;
    stale.push(path);
    if (!options.check) await Deno.writeTextFile(url, text);
  }
  return stale;
}

async function* walkFiles(folder: URL, prefix: string): AsyncGenerator<string> {
  for await (const entry of Deno.readDir(folder)) {
    if (entry.isDirectory) {
      if (entry.name === "node_modules") continue;
      yield* walkFiles(new URL(`${entry.name}/`, folder), `${prefix}${entry.name}/`);
    } else if (entry.isFile) {
      yield `${prefix}${entry.name}`;
    }
  }
}

async function main(): Promise<void> {
  const check = Deno.args.includes("--check");
  const stale = await syncClientImportMaps({ check });
  if (stale.length === 0) {
    console.log("client import maps: up to date");
  } else if (check) {
    console.error(`client import maps are stale: ${stale.join(", ")}; run \`deno task codegen\``);
    Deno.exit(1);
  } else {
    console.log(`client import maps: wrote ${stale.join(", ")}`);
  }
}

if (import.meta.main) {
  await main();
}
