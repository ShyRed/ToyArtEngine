/**
 * The pure parts of `deno task template:smoke` (`template_smoke.ts`, M07 contract §10.2): argument
 * parsing, the step list of each mode, the runner's .NET RID and the Game binary name, the smoke
 * environment (isolated NuGet and .NET CLI folders), PATH filtering for the Deno-missing build,
 * the process-tree stop command, mtime snapshots and their diff, and the comparison of a Game's
 * Managed Imports with the engine repo's import maps. Kept apart from the process runs so
 * `template_smoke_checks_test.ts` tests them (`deno task test` runs no .NET and no network).
 *
 * @module
 */

/** What the smoke test runs: the `dotnet run` path, the Native AOT path, or both. */
export type SmokeMode = "run" | "aot" | "all";

/** The parsed command line of `template_smoke.ts`. */
export interface TemplateSmokeArguments {
  /** Which steps run (`--mode`, default `all`). */
  readonly mode: SmokeMode;
  /** `--dry-run`: print the steps of the mode and run nothing. */
  readonly dryRun: boolean;
  /** `--keep`: leave the temp folder in place for debugging (its path is printed). */
  readonly keep: boolean;
}

const MODES: readonly SmokeMode[] = ["run", "aot", "all"];
const USAGE = "usage: deno task template:smoke [--mode run|aot|all] [--dry-run] [--keep]";

function parseMode(value: string | undefined): SmokeMode {
  if (value === undefined || value === "") throw new Error(`--mode needs a value; ${USAGE}`);
  if (!(MODES as readonly string[]).includes(value)) {
    throw new Error(`unknown mode ${JSON.stringify(value)}; ${USAGE}`);
  }
  return value as SmokeMode;
}

/**
 * Parses `[--mode run|aot|all] [--dry-run] [--keep]` (`--mode=<m>` also works; the last `--mode`
 * wins). Throws a usage error for an unknown flag, a bad mode or a positional argument.
 */
export function parseTemplateSmokeArguments(args: readonly string[]): TemplateSmokeArguments {
  let mode: SmokeMode = "all";
  let dryRun = false;
  let keep = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--mode") {
      mode = parseMode(args[++index]);
    } else if (arg.startsWith("--mode=")) {
      mode = parseMode(arg.slice("--mode=".length));
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--keep") {
      keep = true;
    } else if (arg.startsWith("-")) {
      throw new Error(`unknown option ${arg}; ${USAGE}`);
    } else {
      throw new Error(`unexpected argument ${JSON.stringify(arg)}; ${USAGE}`);
    }
  }
  return { mode, dryRun, keep };
}

/** One step of the smoke test (§10.2), named so the script and the dry run share one list. */
export type SmokeStepId =
  | "pack"
  | "install"
  | "new"
  | "build"
  | "rebuild"
  | "check"
  | "codegen"
  | "browser"
  | "deno-missing"
  | "publish"
  | "server-smoke";

/** A step, what it proves, and the modes that run it. */
export interface SmokeStep {
  readonly id: SmokeStepId;
  readonly title: string;
  readonly modes: readonly Exclude<SmokeMode, "all">[];
}

/** Every step in the order the script runs them. */
export const SMOKE_STEPS: readonly SmokeStep[] = [
  { id: "pack", title: "dotnet pack the engine into a local feed", modes: ["run", "aot"] },
  {
    id: "install",
    title: "dotnet new install the template package (custom hive)",
    modes: ["run", "aot"],
  },
  {
    id: "new",
    title: "dotnet new toyart-game -n SmokeGame --engine-source <feed>",
    modes: ["run", "aot"],
  },
  {
    id: "build",
    title: "first dotnet build (Client Sync: stamp, engine copy, Managed Imports)",
    modes: ["run"],
  },
  { id: "rebuild", title: "second dotnet build changes no file under client/", modes: ["run"] },
  { id: "check", title: "deno task check in client/", modes: ["run"] },
  {
    id: "codegen",
    title: "deno task codegen:check in client/ (the Game protocol files match protocol/schema.ts)",
    modes: ["run"],
  },
  {
    id: "browser",
    title: "dotnet run + Playwright: __toyart.state().ready, no console errors",
    modes: ["run"],
  },
  {
    id: "deno-missing",
    title: "dotnet build without Deno on PATH fails with TAE9701",
    modes: ["run"],
  },
  {
    id: "publish",
    title: "dotnet publish -c Release -r <runner rid> (Native AOT)",
    modes: ["aot"],
  },
  {
    id: "server-smoke",
    title: "server:smoke checks on the published Game binary",
    modes: ["aot"],
  },
];

/** The steps `mode` runs, in order (`all` runs every step). */
export function stepsForMode(mode: SmokeMode): SmokeStep[] {
  return SMOKE_STEPS.filter((step) => mode === "all" || step.modes.includes(mode));
}

/** The .NET runtime identifier of the machine (`win-x64`, `linux-x64`, `linux-arm64`, `osx-arm64`, …). */
export function runnerRid(os: string, arch: string): string {
  const osPart = ({ windows: "win", linux: "linux", darwin: "osx" } as Record<string, string>)[os];
  const archPart = ({ x86_64: "x64", aarch64: "arm64" } as Record<string, string>)[arch];
  if (osPart === undefined || archPart === undefined) {
    throw new Error(`no .NET runtime identifier for ${os}/${arch}`);
  }
  return `${osPart}-${archPart}`;
}

/** The published Game executable: `<game>.Server`, with `.exe` on Windows. */
export function gameBinaryName(gameName: string, os: string): string {
  return `${gameName}.Server${os === "windows" ? ".exe" : ""}`;
}

/** The template package in a feed listing: `ToyArtEngine.Templates.<version>.nupkg`. */
export interface TemplatePackage {
  readonly file: string;
  /** The package version, which is also the version every engine package of the feed carries. */
  readonly version: string;
}

/** Finds the one template package among `fileNames`; throws when there is none or more than one. */
export function findTemplatePackage(fileNames: readonly string[]): TemplatePackage {
  const matches = fileNames.flatMap((file) => {
    const match = /^ToyArtEngine\.Templates\.(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\.nupkg$/
      .exec(file);
    return match === null ? [] : [{ file, version: match[1] }];
  });
  if (matches.length !== 1) {
    throw new Error(
      `expected one ToyArtEngine.Templates.<version>.nupkg in the feed, found ${matches.length}` +
        ` (${fileNames.join(", ") || "empty feed"})`,
    );
  }
  return matches[0];
}

/** The name of `PATH` in `env` (Windows keeps its own spelling, such as `Path`). */
function pathKey(env: Readonly<Record<string, string>>): string {
  return Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
}

/** The PATH value of `env` (any spelling), or "". */
export function pathOf(env: Readonly<Record<string, string>>): string {
  return env[pathKey(env)] ?? "";
}

/** `env` with its PATH (any spelling) replaced by `path`. */
export function withPath(
  env: Readonly<Record<string, string>>,
  path: string,
): Record<string, string> {
  return { ...env, [pathKey(env)]: path };
}

/**
 * The environment of every Game step: the parent's, with `NUGET_PACKAGES` and `DOTNET_CLI_HOME`
 * inside the temp folder (a repacked 0.1.0 never comes from a stale cache, the user's template
 * list stays untouched), no telemetry banner, and no ASP.NET environment from the runner.
 */
export function smokeEnvironment(
  parent: Readonly<Record<string, string>>,
  temp: string,
): Record<string, string> {
  const kept = Object.fromEntries(
    Object.entries(parent).filter(([name]) =>
      !["ASPNETCORE_ENVIRONMENT", "DOTNET_ENVIRONMENT", "NUGET_PACKAGES", "DOTNET_CLI_HOME"]
        .includes(name.toUpperCase())
    ),
  );
  return {
    ...kept,
    NUGET_PACKAGES: `${temp}/nuget`,
    DOTNET_CLI_HOME: `${temp}/dotnet`,
    DOTNET_NOLOGO: "1",
    DOTNET_CLI_TELEMETRY_OPTOUT: "1",
    DOTNET_SKIP_FIRST_TIME_EXPERIENCE: "1",
  };
}

/** The file names an executable `name` may have in a PATH folder. */
export function executableFileNames(name: string, os: string): string[] {
  return os === "windows" ? [`${name}.exe`, `${name}.cmd`, `${name}.bat`] : [name];
}

function pathSeparator(os: string): string {
  return os === "windows" ? ";" : ":";
}

function joinPath(directory: string, file: string): string {
  return `${directory.replace(/[\\/]+$/, "")}/${file}`;
}

/** The first `name` executable on `pathValue`, or null (`isFile` is the file probe; tests fake it). */
export function findExecutable(
  name: string,
  pathValue: string,
  os: string,
  isFile: (path: string) => boolean,
): string | null {
  for (const directory of pathValue.split(pathSeparator(os))) {
    if (directory === "") continue;
    for (const file of executableFileNames(name, os)) {
      const candidate = joinPath(directory, file);
      if (isFile(candidate)) return candidate;
    }
  }
  return null;
}

/** `pathValue` without every folder that holds a `name` executable (the Deno-missing build). */
export function pathWithout(
  name: string,
  pathValue: string,
  os: string,
  isFile: (path: string) => boolean,
): string {
  const separator = pathSeparator(os);
  return pathValue.split(separator)
    .filter((directory) =>
      directory === "" ||
      !executableFileNames(name, os).some((file) => isFile(joinPath(directory, file)))
    )
    .join(separator);
}

/**
 * The command that stops `pid` and its children, or null where a signal does it: on Windows
 * `dotnet run` does not forward a kill to the Game, so `taskkill /T /F` ends the whole tree; on
 * Unix SIGTERM to `dotnet run` reaches the Game, which stops the Vite it started.
 */
export function treeKillCommand(
  pid: number,
  os: string,
): { readonly command: string; readonly args: readonly string[] } | null {
  return os === "windows" ? { command: "taskkill", args: ["/PID", String(pid), "/T", "/F"] } : null;
}

/** Relative path (with `/`) → modification time in ms. */
export type MtimeSnapshot = ReadonlyMap<string, number>;

/**
 * The mtime of every file under `root`, keyed by its `/`-separated relative path. Top-level
 * folders named in `excludedTopLevel` are skipped (`node_modules/` and `dist/` by default, §10.1).
 */
export async function snapshotMtimes(
  root: string,
  excludedTopLevel: readonly string[] = ["node_modules", "dist"],
): Promise<MtimeSnapshot> {
  const snapshot = new Map<string, number>();
  const walk = async (directory: string, relative: string): Promise<void> => {
    for await (const entry of Deno.readDir(directory)) {
      const path = joinPath(directory, entry.name);
      const key = relative === "" ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory) {
        if (relative === "" && excludedTopLevel.includes(entry.name)) continue;
        await walk(path, key);
      } else if (entry.isFile) {
        const mtime = (await Deno.stat(path)).mtime;
        if (mtime === null) throw new Error(`no modification time for ${path}`);
        snapshot.set(key, mtime.getTime());
      }
    }
  };
  await walk(root, "");
  return snapshot;
}

/** The files that appeared, disappeared or changed their mtime between two snapshots (sorted). */
export interface SnapshotDiff {
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly changed: readonly string[];
}

/** Compares two snapshots. */
export function diffSnapshots(before: MtimeSnapshot, after: MtimeSnapshot): SnapshotDiff {
  const added = [...after.keys()].filter((key) => !before.has(key)).sort();
  const removed = [...before.keys()].filter((key) => !after.has(key)).sort();
  const changed = [...after.keys()]
    .filter((key) => before.has(key) && before.get(key) !== after.get(key))
    .sort();
  return { added, removed, changed };
}

/** One line per differing file (`added x`, `removed y`, `changed z`); empty when equal. */
export function describeSnapshotDiff(diff: SnapshotDiff): string[] {
  return [
    ...diff.added.map((path) => `added ${path}`),
    ...diff.removed.map((path) => `removed ${path}`),
    ...diff.changed.map((path) => `changed ${path}`),
  ];
}

/** The parts of a `deno.json` the managed-entry comparison reads. */
export interface DenoJsonLike {
  readonly imports?: Readonly<Record<string, string>>;
  readonly compilerOptions?: Readonly<Record<string, unknown>>;
}

/**
 * The parts of the generated `server/src/ToyArtEngine.Client/import-map.json` (M07 §4.2) the
 * comparison reads; structural, so this file does not depend on the toolchain module.
 */
export interface PackageImportMapLike {
  readonly engine: Readonly<Record<string, string>>;
  readonly dependencies: Readonly<Record<string, string>>;
  readonly compilerOptions: { readonly jsx: string; readonly jsxImportSource: string };
}

/** Where every `@toyart/*` Managed Import must point (I3). */
export const ENGINE_COPY_PREFIX = "./.toyart/engine/";

/**
 * Problems of a Game's Managed Imports after a sync (§4.3, I3), one line each; empty when fine:
 *
 * - every `@toyart/*` key points into `./.toyart/engine/` and, with `packageMap`, equals its
 *   `engine` entry; every `engine` key is present;
 * - every `dependencies` key of `packageMap` is present with the engine repo's root import map
 *   value (and the package map agrees with the root);
 * - every other Game key that the root import map also has carries the root value (no stale pin);
 * - with `packageMap`, `compilerOptions.jsx` and `jsxImportSource` equal the package's.
 */
export function managedImportProblems(
  game: DenoJsonLike,
  root: DenoJsonLike,
  packageMap: PackageImportMapLike | null,
): string[] {
  const problems: string[] = [];
  const gameImports = game.imports ?? {};
  const rootImports = root.imports ?? {};
  const toyartKeys = Object.keys(gameImports).filter((key) => key.startsWith("@toyart/"));
  if (toyartKeys.length === 0) problems.push("client/deno.json has no @toyart/* import");
  for (const key of toyartKeys) {
    const value = gameImports[key];
    if (!value.startsWith(ENGINE_COPY_PREFIX)) {
      problems.push(`${key} is ${JSON.stringify(value)}, not inside ${ENGINE_COPY_PREFIX}`);
    } else if (packageMap !== null && packageMap.engine[key] !== value) {
      problems.push(
        packageMap.engine[key] === undefined
          ? `${key} is not an engine export (stale Managed Import)`
          : `${key} is ${JSON.stringify(value)}, the package says ${
            JSON.stringify(packageMap.engine[key])
          }`,
      );
    }
  }
  if (packageMap !== null) {
    for (const key of Object.keys(packageMap.engine)) {
      if (!(key in gameImports)) problems.push(`${key} is missing`);
    }
    for (const [key, value] of Object.entries(packageMap.dependencies)) {
      if (rootImports[key] !== value) {
        problems.push(
          `import-map.json has ${key} = ${JSON.stringify(value)}, the root deno.json ${
            JSON.stringify(rootImports[key] ?? null)
          }`,
        );
      }
      if (!(key in gameImports)) problems.push(`${key} is missing`);
    }
  }
  for (const [key, value] of Object.entries(gameImports)) {
    if (key.startsWith("@toyart/") || !(key in rootImports)) continue;
    if (rootImports[key] !== value) {
      problems.push(
        `${key} is ${JSON.stringify(value)}, the root deno.json ${
          JSON.stringify(rootImports[key])
        }`,
      );
    }
  }
  if (packageMap !== null) {
    const options = game.compilerOptions ?? {};
    for (const name of ["jsx", "jsxImportSource"] as const) {
      if (options[name] !== packageMap.compilerOptions[name]) {
        problems.push(
          `compilerOptions.${name} is ${JSON.stringify(options[name] ?? null)}, the package says ${
            JSON.stringify(packageMap.compilerOptions[name])
          }`,
        );
      }
    }
  }
  return problems;
}

/**
 * Null when a run failed (non-zero exit) and its output names `code`; else the problem. The
 * Deno-missing build must fail early with TAE9701 (DEV-21, I4).
 */
export function expectedFailureProblem(
  result: { readonly code: number; readonly output: string },
  code: string,
): string | null {
  if (result.code === 0) return `the build succeeded; expected a failure with ${code}`;
  if (!result.output.includes(code)) {
    return `the build failed (exit ${result.code}) without naming ${code}`;
  }
  return null;
}

/** What the run-mode smoke reads on `/?level=level.yard` after walking (M12 contract §15.2). */
export interface CriticalYardObservation {
  /** `__toyart.critical.current().revision`, or 0 without Critical Data. */
  readonly revision: number;
  /** Shape kinds of `__toyart.critical.colliders()`. */
  readonly colliderKinds: readonly string[];
  /** The Player Character's feet (`transform.position.y − characterController.height / 2`). */
  readonly feetY: number;
  /** `__toyart.critical.heightAt` under the character, or null outside the terrain. */
  readonly groundY: number | null;
  /** Horizontal distance (m) between the character's position before and after the walk. */
  readonly walkedM: number;
  /**
   * How far (m) from the proxy's surface a horizontal ray aimed at the first tree or rock proxy
   * hit, or null when the ray hit nothing or there is no proxy to aim at.
   */
  readonly proxyHitErrorM: number | null;
  /** Console errors and page errors the yard page logged. */
  readonly consoleErrors: readonly string[];
}

/** How far the feet may be from the terrain (exit criterion 4). */
export const CRITICAL_YARD_TOLERANCE_M = 0.3;

/** The least horizontal distance the 2 s walk must cover (exit criterion 4: the character moves). */
export const CRITICAL_YARD_MIN_WALK_M = 1;

/** How far a ray's hit may be from the proxy's surface to count as hitting the proxy. */
export const CRITICAL_YARD_PROXY_TOLERANCE_M = 0.05;

/**
 * The problems of a walk on the template's generated yard (exit criterion 4): Critical Data
 * revision >= 1, at least one tree or rock collider (capsule or sphere proxy) that a ray hits at
 * its surface, a walk of at least {@link CRITICAL_YARD_MIN_WALK_M}, the character's feet within
 * {@link CRITICAL_YARD_TOLERANCE_M} of the terrain under it, and no console errors. Empty when it
 * passed.
 */
export function criticalYardProblems(observation: CriticalYardObservation): string[] {
  const problems: string[] = [];
  if (!(observation.revision >= 1)) {
    problems.push(`no Critical Data (revision ${observation.revision})`);
  }
  if (!observation.colliderKinds.some((kind) => kind === "capsule" || kind === "sphere")) {
    problems.push(`no tree or rock collider among [${observation.colliderKinds.join(", ")}]`);
  } else if (observation.proxyHitErrorM === null) {
    problems.push("a ray aimed at a tree or rock proxy hit nothing");
  } else if (observation.proxyHitErrorM > CRITICAL_YARD_PROXY_TOLERANCE_M) {
    problems.push(
      `a ray aimed at a tree or rock proxy hit ${
        observation.proxyHitErrorM.toFixed(3)
      } m from its surface (more than ${CRITICAL_YARD_PROXY_TOLERANCE_M} m)`,
    );
  }
  if (!(observation.walkedM >= CRITICAL_YARD_MIN_WALK_M)) {
    problems.push(
      `the Player Character walked ${
        observation.walkedM.toFixed(3)
      } m in 2 s (less than ${CRITICAL_YARD_MIN_WALK_M} m)`,
    );
  }
  if (observation.groundY === null) {
    problems.push("the Player Character is outside the terrain");
  } else if (Math.abs(observation.feetY - observation.groundY) > CRITICAL_YARD_TOLERANCE_M) {
    problems.push(
      `the Player Character's feet are at y ${observation.feetY.toFixed(3)}, the terrain at ${
        observation.groundY.toFixed(3)
      } (more than ${CRITICAL_YARD_TOLERANCE_M} m apart)`,
    );
  }
  if (observation.consoleErrors.length > 0) {
    problems.push(`console errors:\n    ${observation.consoleErrors.join("\n    ")}`);
  }
  return problems;
}
