/**
 * Client Sync (DIST-03, DIST-12, M07 §4, ADR 0061): copies the engine's TypeScript from the
 * `ToyArtEngine.Client` package into a Game's `client/.toyart/engine/`, rewrites the Managed
 * Imports of `client/deno.json` and writes the Engine Stamp last.
 *
 * The `ToyArtClientSync` MSBuild target runs it only when the Engine Stamp differs from the
 * package version:
 *
 * `deno run --allow-read --allow-write <package>/tools/client_sync.ts --package <package root> --client <client folder> --version <package version>`
 *
 * Shipped in the package under `tools/`: it imports only its neighbours there and Deno built-ins
 * (a Game has no import map for it).
 *
 * @module
 */

import { parseJsonc } from "./jsonc.ts";
import { ToolchainError, toolchainErrors } from "./toolchain_errors.ts";

/** `server/src/ToyArtEngine.Client/import-map.json`, packed as `<package>/import-map.json`. */
export interface PackageImportMap {
  readonly formatVersion: 1;
  /** `@toyart/<pkg>` and `@toyart/<pkg>/<subpath>` → `./.toyart/engine/<pkg>/<file>`, from each package deno.json `exports`. */
  readonly engine: Readonly<Record<string, string>>;
  /** npm/jsr names → exact specifiers (`npm:three@0.187.0`), every root import-map entry imported by a packed engine file, plus `vite` and `@deno/vite-plugin`. Sorted by key. */
  readonly dependencies: Readonly<Record<string, string>>;
  /** compilerOptions the engine source needs: `jsx`, `jsxImportSource`. */
  readonly compilerOptions: { readonly jsx: string; readonly jsxImportSource: string };
}

/** Arguments of the Client Sync script (also its CLI flags). */
export interface ClientSyncOptions {
  /** Root of the unpacked ToyArtEngine.Client package (contains engine/ and import-map.json). */
  readonly packageRoot: string;
  /** The Game's client folder (contains deno.json). */
  readonly clientDirectory: string;
  /** Package version written to the stamp. */
  readonly version: string;
}

/** What a sync did, for the log line and tests. */
export interface ClientSyncResult {
  readonly copiedFiles: number;
  readonly managedImports: number;
  /** Managed keys that were added, changed or removed in deno.json. */
  readonly changedImports: readonly string[];
}

/** Prefix of every engine import key; all such keys are Managed Imports. */
const ENGINE_KEY_PREFIX = "@toyart/";

/** The Engine Stamp, relative to the client folder. */
export const ENGINE_STAMP_FILE = ".toyart/engine.stamp";

/** The synced engine folder, relative to the client folder. */
export const ENGINE_FOLDER = ".toyart/engine";

/**
 * Copies the engine and rewrites the managed entries; throws TAE9705 errors with a cause.
 *
 * Steps (a failure leaves the old stamp, so the next build retries): read `deno.json`, replace
 * `.toyart/engine/` with the package's `engine/`, write `deno.json` only when its text changes,
 * write the Engine Stamp last, print one summary line. When the stamp already equals `version`
 * nothing is read beyond the stamp and nothing is written (the MSBuild target checks this too).
 */
export async function syncClient(options: ClientSyncOptions): Promise<ClientSyncResult> {
  const client = trimSlashes(options.clientDirectory);
  const packageRoot = trimSlashes(options.packageRoot);
  const stampPath = `${client}/${ENGINE_STAMP_FILE}`;
  if ((await readTextOrNull(stampPath))?.trim() === options.version) {
    return { copiedFiles: 0, managedImports: 0, changedImports: [] };
  }

  const denoJsonPath = `${client}/deno.json`;
  const currentText = await step(`read ${denoJsonPath}`, () => Deno.readTextFile(denoJsonPath));
  const importMap = await step(
    `read ${packageRoot}/import-map.json`,
    async () => JSON.parse(await Deno.readTextFile(`${packageRoot}/import-map.json`)),
  ) as PackageImportMap;
  const nextText = await step(
    `read ${denoJsonPath}`,
    () => Promise.resolve(applyManagedImports(currentText, importMap)),
  );

  const engineTarget = `${client}/${ENGINE_FOLDER}`;
  const copiedFiles = await step(`copy the engine into ${engineTarget}`, async () => {
    await Deno.remove(engineTarget, { recursive: true }).catch((error) => {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    });
    return await copyFolder(`${packageRoot}/engine`, engineTarget);
  });

  if (nextText !== currentText) {
    await step(`write ${denoJsonPath}`, () => Deno.writeTextFile(denoJsonPath, nextText));
  }
  await step(`write ${stampPath}`, () => Deno.writeTextFile(stampPath, `${options.version}\n`));

  const before = importsOf(parseJsonc(currentText));
  const after = importsOf(parseJsonc(nextText));
  const managedKeys = Object.keys(after).filter((key) => isManagedKey(key, importMap));
  const changedImports = [...new Set([...Object.keys(before), ...managedKeys])]
    .filter((key) => isManagedKey(key, importMap) && before[key] !== after[key])
    .sort(compareKeys);
  return { copiedFiles, managedImports: managedKeys.length, changedImports };
}

/**
 * Pure: the new deno.json text for `current` text and the package's import map (§4.3).
 *
 * Managed `imports` keys (every `@toyart/` key and every key of `dependencies`) are replaced by
 * exactly the `engine` and `dependencies` entries, sorted, before the Game's own keys in their
 * previous order; stale `@toyart/` keys disappear. `compilerOptions.jsx` and `jsxImportSource`
 * are set, every other key is kept. The text is formatted like `deno fmt` (two spaces, LF,
 * trailing newline). JSONC input is accepted; comments do not survive a rewrite. Throws
 * {@link JsoncSyntaxError} for unparseable text.
 */
export function applyManagedImports(currentDenoJson: string, importMap: PackageImportMap): string {
  const document = parseJsonc(currentDenoJson);
  if (document === null || typeof document !== "object" || Array.isArray(document)) {
    throw new SyntaxError("deno.json must contain a JSON object");
  }
  const result = { ...document } as Record<string, unknown>;

  const managed: Record<string, string> = { ...importMap.engine, ...importMap.dependencies };
  const imports: Record<string, unknown> = {};
  for (const key of Object.keys(managed).sort(compareKeys)) imports[key] = managed[key];
  for (const [key, value] of Object.entries(importsOf(document))) {
    if (!isManagedKey(key, importMap)) imports[key] = value;
  }
  result.imports = imports;

  const compilerOptions = isPlainObject(result.compilerOptions) ? result.compilerOptions : {};
  result.compilerOptions = {
    ...compilerOptions,
    jsx: importMap.compilerOptions.jsx,
    jsxImportSource: importMap.compilerOptions.jsxImportSource,
  };
  return `${JSON.stringify(result, null, 2)}\n`;
}

/** True when Client Sync owns `key` in a Game's `imports`. */
export function isManagedKey(key: string, importMap: PackageImportMap): boolean {
  return key.startsWith(ENGINE_KEY_PREFIX) || Object.hasOwn(importMap.dependencies, key);
}

/** Code-unit order: the same on every machine and locale. */
function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function importsOf(document: unknown): Record<string, unknown> {
  if (!isPlainObject(document) || !isPlainObject(document.imports)) return {};
  return document.imports;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Runs one sync step and turns any failure into TAE9705 naming the step. */
async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (cause) {
    if (cause instanceof ToolchainError) throw cause;
    throw toolchainErrors.clientSyncFailed({ step: name, cause });
  }
}

/**
 * Copies every file below `source` to `target`; returns the file count. Files are written fresh
 * (not `copyFile`), so the copies never inherit a read-only attribute from the NuGet cache.
 */
async function copyFolder(source: string, target: string): Promise<number> {
  await Deno.mkdir(target, { recursive: true });
  let count = 0;
  for await (const entry of Deno.readDir(source)) {
    const from = `${source}/${entry.name}`;
    const to = `${target}/${entry.name}`;
    if (entry.isDirectory) {
      count += await copyFolder(from, to);
    } else if (entry.isFile) {
      await Deno.writeFile(to, await Deno.readFile(from));
      count++;
    }
  }
  return count;
}

async function readTextOrNull(path: string): Promise<string | null> {
  try {
    return await Deno.readTextFile(path);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    throw error;
  }
}

function trimSlashes(path: string): string {
  return path.replace(/[\\/]+$/, "");
}

/** Parses `--package <dir> --client <dir> --version <v>`; null when one is missing. */
export function parseClientSyncArguments(args: readonly string[]): ClientSyncOptions | null {
  const value = (flag: string): string | undefined => {
    const index = args.indexOf(flag);
    return index === -1 ? undefined : args[index + 1];
  };
  const packageRoot = value("--package");
  const clientDirectory = value("--client");
  const version = value("--version");
  if (!packageRoot || !clientDirectory || !version) return null;
  return { packageRoot, clientDirectory, version };
}

async function main(): Promise<void> {
  const options = parseClientSyncArguments(Deno.args);
  if (options === null) {
    console.error(
      "Usage: client_sync.ts --package <package root> --client <client folder> --version <version>",
    );
    Deno.exit(2);
  }
  try {
    const result = await syncClient(options);
    console.log(
      `ToyArt Client Sync: ${options.version}, ${result.copiedFiles} files, ` +
        `${result.managedImports} managed imports (${result.changedImports.length} changed)`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    Deno.exit(1);
  }
}

if (import.meta.main) {
  await main();
}
