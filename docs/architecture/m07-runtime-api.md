# M07 runtime API contract

- Status: accepted for implementation; **binding for M07** (milestone [M07 First Game Template](../roadmap/m07-first-game-template.md)). Where it disagrees with the M01–M06 contracts, this document wins.
- Date: 2026-11-30
- Toolchain: .NET SDK 11.0.100 (`net11.0`), Deno 2.9.5 (TypeScript 6.0.3), Vite 8.3.8, Playwright 1.63.0, `Microsoft.Build.NoTargets` 3.7.134. No new NuGet or npm package.

Several engineers implement M07 against this document **in parallel**. It fixes every new package
layout, MSBuild property and target, template file and parameter, TS export, task, error code and
test location of M07. The M01–M06 contracts stay binding for everything this document does not
change. Terms follow [CONTEXT.md](../../CONTEXT.md) exactly; the terms M07 adds are listed in §11.4.

Approach in one paragraph: **a Game is made the way Game Developers will make it, and the engine
repo proves it on every change.** `dotnet new toyart-game` writes a `Server/` project that
references `ToyArtEngine.Server` and `ToyArtEngine.Client` from NuGet and a `client/` Vite app
calling `createGame`. On every `dotnet build` the `ToyArtEngine.Client` targets first check that
Deno is installed and new enough (DEV-21), then run **Client Sync**: a dependency-free Deno script
shipped in the package copies the engine's TS source into `client/.toyart/engine/` and rewrites the
**managed entries** of `client/deno.json` (every `@toyart/*` export and the engine's npm pins),
but only when the package version differs from the stamp of the last sync (DIST-03, DIST-12).
`dotnet run` starts the server, which starts Vite in `client/` through the M06 Dev Proxy.
`dotnet publish` runs `deno task build` in `client/` and embeds `client/dist/` in the Native AOT
binary with the same targets file the DevHost now imports from source (DIST-09, DIST-10). A new
CI job packs the engine into a local feed, generates a Game, builds, checks, runs it in a browser
and publishes it (QA-15).

How to read the signatures (same rules as M01–M06):

- Code blocks are the **public contract**. Implementations may add private helpers but must not
  add, rename or change public members, MSBuild properties, template parameters or tasks without
  updating this document.
- MUST, MUST NOT and "fails with TAEnnnn" are binding, and each one has a test (§10).
- Numbers marked **VERIFIED** were measured on the reference machine (Windows 11) or in CI;
  numbers marked **TUNED** are chosen here and live in one named constant or property.

## Contents

0. Decisions at a glance (0.1 checks the design rests on, 0.2 considered and not adopted)
1. Invariants
2. Packages and file layout
3. `ToyArtEngine.Client`: package layout and MSBuild targets (DIST-02, DIST-03, DIST-09, DEV-21)
4. Client Sync script and the managed import map (DIST-03, DIST-12)
5. Doctor (DEV-21)
6. The `toyart-game` template (DIST-05)
7. Engine changes for Games (`toyartVite`, packed `.tsx`, the engine repo on the same targets)
8. Errors
9. Tasks
10. Tests and CI (QA-15)
11. Implementation streams; ADRs; doc updates; terms; risks
12. Deferred to later milestones

---

## 0. Decisions at a glance

| Topic                           | Decision                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who copies (Client Sync)        | A **Deno script shipped in the package** (`tools/client_sync.ts`, no imports outside its folder) copies the engine and rewrites `client/deno.json`; the MSBuild target only checks the stamp and runs it. Deno is required by every Game anyway, and the logic is testable with `deno test`. ADR 0061.                                         |
| When it copies                  | Only when `client/.toyart/engine.stamp` differs from the package version (or is missing). An unchanged build touches no file (exit criterion 2). A sync replaces `.toyart/engine/` completely, so files removed from the engine disappear.                                                                                                     |
| Managed import map (DIST-12)    | No markers: the **managed entries** of `client/deno.json` `imports` are every key starting with `@toyart/` plus every npm name in the package's `import-map.json`. Sync rewrites exactly those (removing stale `@toyart/` keys) and keeps every other key, value and order. `compilerOptions.jsx`/`jsxImportSource` are managed too. ADR 0061. |
| Where the import map comes from | `server/src/ToyArtEngine.Client/import-map.json` is **generated by `deno task codegen`** (checked by `codegen:check`) from each package's `deno.json` `exports` and the root import map entries that shipped engine files import. `dotnet pack` needs no Deno.                                                                                 |
| Build and publish (DIST-09)     | The `ToyArtEngine.Client` targets build the client (`deno task build` in `client/`) when publishing and embed `client/dist/**` as `toyart-client/…` resources in Release builds. The template's `Program.cs` calls `UseEmbeddedClient(typeof(Program).Assembly)`. ADR 0062.                                                                    |
| Engine repo (DIST-10)           | The DevHost **imports the same targets file from source** with Client Sync and the prerequisite check off and its client folder set to `apps/sandbox`; it keeps building against `packages/` through the Deno workspace. One embed implementation, no packing during engine development. ADR 0062.                                             |
| Prerequisites (DEV-21)          | MSBuild target `ToyArtCheckPrerequisites` runs `deno --version` before Client Sync and fails with TAE9701 (missing) or TAE9702 (too old) plus install instructions. `deno task doctor` (repo and template) also checks the .NET SDK (TAE9703). The minimum versions have one source (§5).                                                      |
| Versions                        | Packages stay at `VersionPrefix` 0.1.0 (no `0.0.0-dev.<build>` yet: nothing is published, M17 owns release versioning). The template's `EngineVersion` default stays `$(Version)`, guarded by the existing `VerifyTemplateEngineVersion` target.                                                                                               |
| Local feed                      | New template parameter `--engine-source <folder>`: when set, the Game gets a `nuget.config` with that folder before nuget.org. The smoke test uses it with an **isolated `NUGET_PACKAGES` folder**, so a repacked 0.1.0 never comes from a stale cache.                                                                                        |
| Starter Game                    | The template is a small playable Game on the public API: a top-down toy on a Level document, a HUD label and a pause Screen, English String Table. Its Content Folder is imported by the repo's `assets:import` (it is a Project like `apps/*`) and committed with its manifest, so a new Game runs without the import tools.                  |
| Vite config                     | New `toyartVite(options?)` in `@toyart/engine/vite` returns the plugin list every Game needs (Deno resolution, the content plugin, the no-Game-server plugin). The sandbox, the demo and the template use it; no Game copies plugin wiring.                                                                                                    |
| QA-15 in CI                     | Two new jobs, each ≤ 10 min: `template` (pack, generate, build twice, `deno task check`, `dotnet run` + Playwright first Frame, Deno-missing build) and `template-aot` (pack, generate, `dotnet publish -r linux-x64`, `server:smoke`). Both run `deno task template:smoke` with a mode.                                                       |
| Errors                          | New range **TAE97xx: tooling (Client Sync, Game build, doctor)**. MSBuild errors carry the code (`<Error Code="TAE9701" …>`); the Deno tools use a `defineErrors` catalog in `tools/toolchain/`.                                                                                                                                               |

### 0.1 Checks the design rests on

- A packed package keeps its `deno.json` inside `.toyart/engine/<pkg>/`; Deno resolves
  `@toyart/<pkg>` through the Game's `imports` and does not treat the nested `deno.json` as a
  workspace member. **VERIFIED** (Deno 2.9.5, `deno check` of a Game-like folder importing
  `@toyart/core` with the nested file present and absent).
- `dotnet publish` sets `_IsPublishing=true` during the build it runs, so a target with
  `BeforeTargets="PrepareForBuild"` can build the client before resources are collected.
  Streams MUST confirm this on .NET SDK 11.0.100 and record an Implementation note if not.
- The template engine replaces `sourceName` (`ToyGame`) in file names and contents and its
  `lower_safe_name` form (`toygame`) in contents.

### 0.2 Considered and not adopted

- **MSBuild `Copy` plus an inline C# task for the JSON rewrite:** two implementations of one
  feature, untestable without MSBuild, and JSON editing in an inline task is fragile.
- **A Deno workspace in the Game** (`"workspace": [".toyart/engine/*"]`): mirrors the repo, but
  the Game's own `fmt`, `lint`, `check` and `test` would walk the engine source, and DIST-03 names
  an import map.
- **Comment markers in `deno.json`:** `deno fmt` and editors keep comments, but a hand edit between
  markers is silently lost; key ownership is simpler to state and to test.
- **Shipping the asset import tools to Games now:** they pull WASM encoders and vendored code;
  Games get them with the editor work (§12).
- **`0.0.0-dev.<build>` versions now:** nothing consumes them before M17's release pipeline; the
  isolated NuGet folder solves the stale-cache problem for local feeds.

---

## 1. Invariants

- **I1 No hand edits are lost silently.** Client Sync writes only the managed entries (§4.3);
  every other key of `client/deno.json`, every file outside `client/.toyart/`, and the whole of
  `Server/` stay untouched.
- **I2 Idempotent and quiet.** With the stamp equal to the package version, a build runs no Deno
  process for the sync, writes no file and changes no timestamp under `client/`.
- **I3 Same versions.** After a sync, every managed npm entry in `client/deno.json` equals the
  engine repo's root import map entry for that name at pack time; every `@toyart/*` entry points
  into `./.toyart/engine/`.
- **I4 Early, actionable failures.** A missing or too-old Deno fails `dotnet build` before any
  other target that needs Deno, with a TAE97xx code, the found version and install instructions.
- **I5 Public API only.** The template's client imports only `@toyart/engine`,
  `@toyart/engine/vite`, `@toyart/engine/preact` (if it uses Preact) and its own files, like
  `apps/demo` (ADR 0014, DEV rules for the demo).
- **I6 DIST-10 unchanged.** The engine repo never needs `dotnet pack` to build, run or test the
  sandbox, the demo or the DevHost.

---

## 2. Packages and file layout

```
server/src/ToyArtEngine.Client/
  ToyArtEngine.Client.csproj        packs engine/, schemas/, tools/, import-map.json, buildTransitive/ (§3.1)
  import-map.json                   generated by `deno task codegen` (§4.2); committed
  buildTransitive/ToyArtEngine.Client.targets   prerequisite check, Client Sync, client build, embed (§3.2)
  README.md                         updated (properties, targets, errors)
tools/toolchain/                    new: shared by the doctor, Client Sync and the smoke test
  versions.ts                       MINIMUM_DENO_VERSION, MINIMUM_DOTNET_SDK_VERSION, compareVersions()
  toolchain_errors.ts               defineErrors catalog TAE97xx
  client_sync.ts                    the shipped Client Sync script (§4); relative imports only
  client_import_map.ts              codegen of import-map.json (§4.2)
  doctor.ts                         `deno task doctor` (§5)
  *_test.ts
tools/template/
  template_smoke.ts                 `deno task template:smoke` (§10.2)
  template_smoke_checks.ts          pure helpers (+ _test.ts)
  smoke_output.ts                   live Game server output and the browser-step budget (+ _test.ts)
templates/content/toyart-game/      the template (§6)
packages/assets/vite/               + toyart_vite.ts (§7.1)
packages/engine/vite.ts             + re-export toyartVite
server/hosts/ToyArtEngine.DevHost/ToyArtEngine.DevHost.csproj   imports the Client targets (§7.3)
```

`tools/toolchain/client_sync.ts` and `tools/toolchain/versions.ts` and
`tools/toolchain/toolchain_errors.ts` are packed into the Client package under `tools/` and MUST
import only each other (relative paths) and Deno built-ins: in a Game there is no import map for
them.

Implementation note (stream A): `tools/toolchain/jsonc.ts` (`parseJsonc`, `JsoncSyntaxError`: JSON
with comments and trailing commas, errors with line and column) is a fourth shipped file, because
`client_sync.ts` must read JSONC without `@std/jsonc`; it is packed as `tools/jsonc.ts`. The
packaging test (§10.4) is `tools/toolchain/client_package_test.ts`; it also asserts that the packed
`tools/` files are exactly `client_sync.ts`, what it imports, and `versions.ts`.

---

## 3. `ToyArtEngine.Client` (DIST-02, DIST-03, DIST-09, DEV-21)

### 3.1 Package layout

| Package path                                                             | From                                                                           |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `engine/<pkg>/**`                                                        | `packages/<pkg>/**/*.ts`, **`*.tsx`** (new) and `*.json`, same excludes as M06 |
| `schemas/**`                                                             | `schemas/**/*.json` (unchanged)                                                |
| `import-map.json`                                                        | `server/src/ToyArtEngine.Client/import-map.json` (§4.2)                        |
| `tools/client_sync.ts`, `tools/versions.ts`, `tools/toolchain_errors.ts` | `tools/toolchain/` (§4)                                                        |
| `buildTransitive/ToyArtEngine.Client.targets`                            | unchanged path, new content (§3.2)                                             |
| `README.md`                                                              | unchanged path                                                                 |

The package size is measured and recorded in the milestone page (**VERIFIED** number, no budget
yet; the prebuilt editor arrives in M08).

### 3.2 MSBuild properties and targets

Properties (all overridable in the Game's `.csproj`; defaults set in the targets file only when
empty):

| Property                   | Default                                                                | Meaning                                                           |
| -------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `ToyArtClientDirectory`    | `$(MSBuildProjectDirectory)/../client/`                                | The Game's client folder (must contain `deno.json`, else TAE9704) |
| `ToyArtDenoCommand`        | `deno`                                                                 | Deno executable                                                   |
| `ToyArtMinimumDenoVersion` | `2.9.5` (equals `MINIMUM_DENO_VERSION`, tested)                        | DEV-21 minimum                                                    |
| `ToyArtCheckPrerequisites` | `true`                                                                 | Run `ToyArtCheckPrerequisites`                                    |
| `ToyArtClientSync`         | `true`                                                                 | Run `ToyArtClientSync`                                            |
| `ToyArtBuildClient`        | `true` while publishing (`'$(_IsPublishing)' == 'true'`), else `false` | Run `deno task build` in the client folder                        |
| `ToyArtEmbedClient`        | `true` when `'$(Configuration)' == 'Release'`, else `false`            | Embed `$(ToyArtClientDist)**` as `toyart-client/…`                |
| `ToyArtClientDist`         | `$(ToyArtClientDirectory)dist/`                                        | Built client folder                                               |

Targets, in order:

1. **`ToyArtCheckPrerequisites`** (`BeforeTargets="ToyArtClientSync;ToyArtBuildClient"`,
   condition `ToyArtCheckPrerequisites`): `Exec` `"$(ToyArtDenoCommand)" --version` with
   `IgnoreExitCode`, `ConsoleToMSBuild`; not found or non-zero → `<Error Code="TAE9701">`; parses
   `deno X.Y.Z` from the first line; lower than `ToyArtMinimumDenoVersion` → `<Error Code="TAE9702">`.
   Messages follow §8. Runs at most once per build (`Inputs`-free, guarded by a property set on
   success).
2. **`ToyArtClientSync`** (`AfterTargets="Restore"`, `BeforeTargets="BeforeBuild"`, condition
   `ToyArtClientSync`): missing `$(ToyArtClientDirectory)deno.json` → TAE9704. Reads
   `$(ToyArtClientDirectory).toyart/engine.stamp` (`ReadLinesFromFile`); equal to the package
   version → **nothing else happens** (I2). Otherwise `Exec`
   `"$(ToyArtDenoCommand)" run --allow-read --allow-write "<package>/tools/client_sync.ts" --package "<package root>" --client "$(ToyArtClientDirectory)" --version "<package version>"`;
   a non-zero exit → `<Error Code="TAE9705">` (the script prints the cause). The package root and
   version come from `$(MSBuildThisFileDirectory)..` and a property the csproj writes into the
   targets at pack time (`ToyArtEnginePackageVersion`, from `$(Version)`).
3. **`ToyArtBuildClient`** (`BeforeTargets="PrepareForBuild"`, condition `ToyArtBuildClient`):
   `Exec` `"$(ToyArtDenoCommand)" task build` in `$(ToyArtClientDirectory)`; non-zero →
   `<Error Code="TAE9706">`; no `$(ToyArtClientDist)index.html` afterwards → `<Error Code="TAE9707">`.
4. **`ToyArtEmbedClient`** (`BeforeTargets="PrepareForBuild"`, `AfterTargets="ToyArtBuildClient"`,
   condition `ToyArtEmbedClient`): the M06 DevHost embed logic moved here unchanged
   (`EmbeddedResource` with `LogicalName="toyart-client/%(RecursiveDir)%(Filename)%(Extension)"`,
   backslashes replaced by `/`). Missing dist folder → high-importance message (not an error)
   naming `deno task build`, except while publishing, where it is TAE9707.

Target names, property names and TAE codes are public (Game Developers may set or call them).

Implementation note (stream A): the source targets file sets
`<ToyArtEnginePackageVersion>0.0.0-source</ToyArtEnginePackageVersion>`; the csproj target
`_ToyArtWriteVersionedTargets` (before `_GetPackageFiles`/`GenerateNuspec`) writes a copy with
`$(Version)` in its place to `obj/` and packs that copy as `buildTransitive/` (it fails when the
placeholder is missing). The package root is the internal property `ToyArtPackageRoot`. The client
folder is passed to the script as an absolute path plus `.` so a trailing backslash cannot escape
the closing quote. TAE9701 is also raised when `deno --version` succeeds but prints no
`deno X.Y.Z` line. `ToyArtClientSync` runs the script only when the stamp differs, but the
script repeats the check (an equal stamp returns zero counts and writes nothing), so running it by
hand is idempotent too. **VERIFIED** on .NET SDK 11.0.100 (Windows): `dotnet publish` sets
`_IsPublishing` at evaluation, so `ToyArtBuildClient` runs before `PrepareForBuild` and the embed
picks up the fresh `dist/`; a packed 0.1.0 package is 1.5 MB with 783 engine files. The DevHost now
fails a **publish** without `apps/sandbox/dist/index.html` with TAE9707 (M06: a message), as the
embed rule above says for every project; plain builds still only print the message.

---

## 4. Client Sync script and the managed import map (DIST-03, DIST-12)

### 4.1 `tools/client_sync.ts`

```ts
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

/** Copies the engine and rewrites the managed entries; throws TAE9705 errors with a cause. */
export function syncClient(options: ClientSyncOptions): Promise<ClientSyncResult>;

/** Pure: the new deno.json text for `current` text and the package's import map (§4.3). */
export function applyManagedImports(currentDenoJson: string, importMap: PackageImportMap): string;
```

Steps of `syncClient`, in this order (a failure in any step leaves the old stamp, so the next
build retries):

1. Read and parse `<client>/deno.json` (JSONC allowed: comments and trailing commas are accepted
   on read); unparseable → TAE9705 naming the file, line and column.
2. Delete `<client>/.toyart/engine/` if present, copy `<package>/engine/**` there (create folders;
   clear the read-only attribute of copied files, NuGet caches are read-only on some systems).
3. Write `<client>/deno.json` with `applyManagedImports` only when the text changes.
4. Write `<client>/.toyart/engine.stamp` (the version, one line, `\n`) **last**.
5. Print one line: `ToyArt Client Sync: <version>, <n> files, <m> managed imports (<k> changed)`.

Implementation note (stream A): `PackageImportMap` (§4.2) is declared in `client_sync.ts`. The
module also exports `isManagedKey(key, importMap)`, `parseClientSyncArguments(args)` and the
constants `ENGINE_STAMP_FILE` and `ENGINE_FOLDER` (for the smoke test). `applyManagedImports` runs
before the copy, so an unparseable `deno.json` fails before any file changes. JSONC comments are
accepted on read but **not kept** when the file is rewritten (it is written as `deno fmt`-style
JSON); a file that needs no change keeps its comments. Copies are written with
`readFile`/`writeFile`, so they never inherit a read-only attribute.

### 4.2 `import-map.json` (generated)

```ts
/** server/src/ToyArtEngine.Client/import-map.json */
export interface PackageImportMap {
  readonly formatVersion: 1;
  /** `@toyart/<pkg>` and `@toyart/<pkg>/<subpath>` → `./.toyart/engine/<pkg>/<file>`, from each package deno.json `exports`. */
  readonly engine: Readonly<Record<string, string>>;
  /** npm/jsr names → exact specifiers (`npm:three@0.187.0`), every root import-map entry imported by a packed engine file, plus `vite` and `@deno/vite-plugin`. Sorted by key. */
  readonly dependencies: Readonly<Record<string, string>>;
  /** compilerOptions the engine source needs: `jsx`, `jsxImportSource`. */
  readonly compilerOptions: { readonly jsx: string; readonly jsxImportSource: string };
}
```

`tools/toolchain/client_import_map.ts` generates it; `deno task codegen` runs it and
`codegen:check` fails when it is stale. Test-only imports (`@std/assert`, `playwright`) never
appear. The file is canonical JSON (sorted keys, two-space indent, trailing newline).

Implementation note (stream A): the packed engine files are read from the csproj's `EngineFile`
`Include`/`Exclude` globs (one source). `dependencies` also always contains the
`jsxImportSource` package (`preact`); a packed file importing a name the root import map lacks, or
a test-only name, fails the codegen. `templates/check.deno.json` holds `imports` (engine entries
mapped to `../packages/…`, the same `dependencies`, and the template client's own non-managed
`imports`, relative ones rebased onto `templates/`), the root `compilerOptions` and `"lock": false`
(no lockfile next to it).

### 4.3 Managed entries

- Managed `imports` keys: every key starting with `@toyart/` (present in the file or in
  `engine`) and every key of `dependencies`. After a sync the file contains exactly the
  `engine` and `dependencies` entries for them; `@toyart/` keys not in `engine` are removed.
- Order: managed keys first, sorted; then the Game's own keys in their previous order.
- `compilerOptions.jsx` and `compilerOptions.jsxImportSource` are set; other `compilerOptions`
  keys are kept.
- Nothing else in the file changes; the output is formatted like `deno fmt` (two spaces, LF,
  trailing newline) so a sync followed by `deno fmt --check` passes.

---

## 5. Doctor (DEV-21)

```ts
// tools/toolchain/versions.ts (relative imports only)
export const MINIMUM_DENO_VERSION = "2.9.5";
export const MINIMUM_DOTNET_SDK_VERSION = "11.0.100";
/** Numeric SemVer comparison of `major.minor.patch` (pre-release tags sort before the release). */
export function compareVersions(a: string, b: string): number;
```

`deno task doctor` (repo root) runs `tools/toolchain/doctor.ts`; the template's
`client/deno.json` task `doctor` runs `client/tools/doctor.ts`, a **committed copy** of the repo
file kept equal by a test (it must run before the first `dotnet build`, so it cannot live in
`.toyart/`). It prints one line per check and exits 1 if any fails:

- Deno: `Deno.version.deno` ≥ minimum, else TAE9702.
- .NET SDK: `dotnet --list-sdks`; not found → TAE9703; no SDK ≥ minimum → TAE9703 listing the
  found SDKs.
- Each failure prints the install URL (`https://docs.deno.com/runtime/getting_started/installation/`,
  `https://dotnet.microsoft.com/download`) and the minimum version.

A test asserts `MINIMUM_DENO_VERSION` equals `ToyArtMinimumDenoVersion` in the targets file and
`deno-version` in `.github/workflows/ci.yml`, and `MINIMUM_DOTNET_SDK_VERSION` equals
`global.json` `sdk.version`.

---

## 6. The `toyart-game` template (DIST-05)

### 6.1 Parameters (`.template.config/template.json`)

| Symbol          | CLI               | Default      | Effect                                                                                    |
| --------------- | ----------------- | ------------ | ----------------------------------------------------------------------------------------- |
| `EngineVersion` | `--EngineVersion` | `$(Version)` | Unchanged (M06): `TOYART_ENGINE_VERSION` in `Server/*.csproj`                             |
| `EngineSource`  | `--engine-source` | empty        | When set, adds `nuget.config` with `<add key="toyart-local" value="…"/>` before nuget.org |

`sourceName` stays `ToyGame`; the Project id (`ToyArt:Project:Id`) is the `lower_safe_name` form.

### 6.2 Files

```
<Name>/
  <Name>.slnx                      Server project only
  global.json                      sdk 11.0.100, rollForward latestFeature
  Directory.Build.props/.targets   empty roots: no MSBuild settings inherited from folders above the Game
  Directory.Packages.props         ManagePackageVersionsCentrally false (versions stay in the csproj)
  nuget.config                     only with --engine-source
  .gitignore                       bin/, obj/, client/.toyart/, client/dist/, client/node_modules/, *.db*, toyart-data/
  AGENTS.md, CLAUDE.md             Game Developer instructions for agents (CLAUDE.md = "@AGENTS.md")
  README.md                        doctor, run, publish, layout, upgrade (bump EngineVersion, dotnet build)
  Server/
    <Name>.Server.csproj           PackageReference Server + Client (TOYART_ENGINE_VERSION), PublishAot
    Program.cs                     AddToyArtEngine().UseEmbeddedClient(typeof(Program).Assembly); MapToyArtEngine(); public partial class Program
    appsettings.json               Urls http://localhost:5000, Project Id, Storage paths
    appsettings.Development.json   Project ContentRoot ../client/content; Dev ViteCommand deno, ViteArguments [task, dev:vite], ViteWorkingDirectory ../client, ViteUrl http://localhost:5173
    Properties/launchSettings.json Development, http://localhost:5000 (M06)
  client/
    deno.json                      tasks (§6.3), nodeModulesDir auto, imports: managed entries (written by Client Sync) — committed with the current engine's entries
    index.html, main.ts            createGame({ container: "#game", project }); start
    toyart.project.ts              defineProject: content folder, Plugin, start Level, strings
    vite.config.ts                 plugins: toyartVite() (§7.1); port 5173 strictPort; build.outDir dist
    src/                           the starter Plugin: player, HUD, pause Screen
    content/                       Level document, strings/en.strings.json, imported/ + assets.manifest.json (committed)
    tools/doctor.ts                copy of tools/toolchain/doctor.ts (§5) and versions.ts/toolchain_errors.ts it imports
```

The starter (I5): a top-down toy on a small Level document made of built-in shapes (no imported
meshes or textures), moved with the M02 Character Controller and the M01 Actions; a HUD label
from the String Table; a pause Screen (Escape / Start) with Resume using `@toyart/ui` widgets.
It MUST expose `window.__toyart` in dev builds like the demo (engine default) so the smoke test
sees `state().ready`.

**Implementation note (review).** The `ToyArtEngine.Client` reference in `<Name>.Server.csproj`
carries `PrivateAssets="all"`. The targets ship under `buildTransitive/`, which NuGet's default
`PrivateAssets` (`contentfiles;analyzers;build`) does not cover, so without it every project that
references `Server/` (a test project) would run Client Sync against a client folder relative to
itself (TAE9704), race the server's sync on a parallel build and embed `client/dist/` too.
`tools/template/template_server_project_test.ts` checks the attribute.

**Implementation note (review).** `Directory.Build.props`, `Directory.Build.targets` and
`Directory.Packages.props` at the Game root stop MSBuild and NuGet from walking up into an
enclosing repository. Without them a Game generated inside an engine clone inherited its
`TreatWarningsAsErrors` and central package management, and restore failed with NU1008 on the
csproj's versioned `PackageReference` items. The root `README.md` and `templates/README.md`
generate the Game with `-o ../MyGame` anyway (the Deno workspace of the repo still applies inside
it). `tools/template/template_server_project_test.ts` checks the three files.

**Implementation note (stream B).** Files added to the list above: `.template.config/dotnetcli.host.json`
(maps the `EngineSource` symbol to the CLI name `--engine-source`; `EngineVersion` keeps
`--EngineVersion`), a computed symbol `HasEngineSource` that excludes `nuget.config` when the option
is empty, `.gitattributes` (`* text=auto eol=lf`: the committed manifest records content hashes, which
a CRLF checkout would break) and `client/content/prefabs/` (`prefab.block`, `prefab.marble`). The
starter collects marbles: Component `marble`, Resource `marbles` (`collected`, `total`), Level
Script `playroom` (counts the Level's marbles) and System `game.collectMarbles` in Plugin `game`
(`src/marbles.ts`, `src/game_plugin.ts`); Plugin `gameUi` (`src/ui/`) adds the HUD counter
(`hudCounter`, key `hud.marbles`, top-left Slot) and the pause Screen `game.pause`, and only the
page adds it. Plugin, Screen and export names avoid the `ToyGame` source name, so a generated Game
does not get them renamed. The Project name is the `lower_safe_name` form, so a Game name must give
a lower-case kebab name (letters and digits; `.`, `-` or `_` in the name would fail `defineProject`
with TAE9012). The committed manifest's `$schema` points at the engine repo's `schemas/` folder and
does not resolve in a generated Game (harmless; the Game-side tools of §12 fix it).

### 6.3 Client tasks (`client/deno.json`)

| Task       | Command                                                                     |
| ---------- | --------------------------------------------------------------------------- |
| `dev`      | `dotnet run --project ../Server` (ADR 0021: either entry starts everything) |
| `dev:vite` | `deno run -A npm:vite --configLoader native`                                |
| `build`    | `deno run -A npm:vite build --configLoader native`                          |
| `check`    | `deno check main.ts toyart.project.ts vite.config.ts src/`                  |
| `doctor`   | `deno run --allow-run --allow-env tools/doctor.ts`                          |

**Implementation note (stream B).** One more task, `test`: `deno test --allow-read src/` (the
headless test of §10.4). The client `deno.json` also carries `fmt` options equal to the repo's
(`lineWidth` 100; generated documents, the manifest and `content/schemas/` excluded), so a Game's
`deno fmt` and the repo's agree, and one Game key, `"@std/assert": "jsr:@std/assert@1.0.19"`, after
the managed entries (the test imports it).

### 6.4 Template content in the engine repo

- `templates/content/toyart-game/client/` is a **Project** for `tools/assets/projects.ts`:
  `deno task assets:import` imports its Content Folder and `assets:check` checks it, like
  `apps/*`. `deno task codegen` writes its `content/schemas/`.
- The repo checks the template's TS against the repo source: `deno task check` type-checks
  `templates/content/toyart-game/client/` with `--config templates/check.deno.json`, a file
  **generated by `deno task codegen`** from the same data as `import-map.json` but mapping
  `@toyart/*` to `../packages/…` (checked by `codegen:check`). The template client is formatted
  and linted by the repo's `fmt` and `lint` tasks like `apps/` (`.toyart/`, `dist/`,
  `node_modules/` excluded).
- The committed `client/deno.json` managed entries equal a fresh `applyManagedImports` result for
  the current `import-map.json` (tested), so a generated Game's first sync changes no import.

**Implementation note (stream B).** The root `deno.json` `exclude` keeps `templates/` and
un-excludes the client (`"!templates/content/toyart-game/client/"`), so explicit paths in `fmt`,
`lint`, `check` and `test` reach it; `templates/content/*/client/content/schemas/` joins the `fmt`
excludes. Under the root config the client resolves `@toyart/*` through the workspace, so
`deno task test` also runs `templates/content/toyart-game/client/` (the headless test of §10.4), as
a second `deno test --allow-read` call: the client is not a workspace member, and type-checked in
one program with the package tests its `declare module "@toyart/engine"` augmentations break theirs.
`deno task check` runs `deno check --no-lock --config templates/check.deno.json
templates/content/toyart-game/client/` (`--no-lock`: no `templates/deno.lock`). That check includes
`src/*_test.ts`, so `templates/check.deno.json` must also map the client's own (non-managed)
`imports` keys (`@std/assert`), and it should exclude `**/.toyart/`, `**/dist/`, `**/node_modules/`.
`tools/assets/projects.ts` lists the template client in `TEMPLATE_PROJECT_FOLDERS`; the tests that
list every Project (`tools/assets/projects_test.ts`, `tools/assets/import_test.ts`,
`tools/schemas_test.ts`) now expect `["demo", "sandbox", "toygame"]`.

**Implementation note (integration).** The "tested" equality above and the copies of §5 live in
`tools/toolchain/template_client_test.ts`: `client/tools/doctor.ts`, `versions.ts` and
`toolchain_errors.ts` are byte copies of `tools/toolchain/`, and the committed `client/deno.json`
is exactly `applyManagedImports(<file>, import-map.json)`, formatting included (Client Sync writes
arrays one item per line, which `deno fmt` keeps), so a Game's first sync rewrites nothing.

---

## 7. Engine changes for Games

### 7.1 `toyartVite` (`@toyart/engine/vite`)

```ts
/** Options of {@link toyartVite}. */
export interface ToyartViteOptions {
  /** Content Folder relative to the Vite root. Default "content". */
  readonly content?: string;
}

/**
 * Every Vite plugin a Game needs, in order: Deno resolution (`@deno/vite-plugin`, with POSIX
 * paths on Windows), the content plugin (M04) and the no-Game-server plugin (M06).
 */
export function toyartVite(options?: ToyartViteOptions): Plugin[];
```

`apps/sandbox/vite.config.ts` and `apps/demo/vite.config.ts` switch to it (their extra settings
stay). The Windows POSIX-path workaround moves from the app configs into `toyartVite`.

### 7.2 Packed `.tsx`

The csproj packs `*.tsx` (the dev panels and the Preact JSX check); a test asserts every file a
packed engine file imports by relative path is itself packed (no dangling import in a Game).

### 7.3 DevHost on the shared targets (DIST-10)

`ToyArtEngine.DevHost.csproj` drops its own `ToyArtEmbedClient` target and imports
`../../src/ToyArtEngine.Client/buildTransitive/ToyArtEngine.Client.targets` with
`ToyArtClientDirectory=../../../apps/sandbox/`, `ToyArtClientSync=false`,
`ToyArtCheckPrerequisites=false`, `ToyArtBuildClient=false` (CI builds the sandbox first, as in
M06). Behaviour of `dotnet build`/`publish` of the DevHost is unchanged (the M06 aot job proves it).

---

## 8. Errors

New range row in `docs/errors.md`: `TAE97xx | tooling: prerequisites, Client Sync, Game build (M07)`.

| Code    | Title                   | Raised by                    | Message must say                                                                    |
| ------- | ----------------------- | ---------------------------- | ----------------------------------------------------------------------------------- |
| TAE9701 | Deno not found          | MSBuild check                | `deno` was not found on PATH (or `ToyArtDenoCommand`); install URL; minimum version |
| TAE9702 | Deno too old            | MSBuild check, doctor        | found and minimum version; install/upgrade (`deno upgrade`)                         |
| TAE9703 | .NET SDK missing or old | doctor                       | found SDKs; minimum; install URL                                                    |
| TAE9704 | Client folder not found | MSBuild Client Sync          | the resolved `ToyArtClientDirectory`; how to set it                                 |
| TAE9705 | Client Sync failed      | Client Sync script / MSBuild | the step (read deno.json, copy, write) and the cause                                |
| TAE9706 | Client build failed     | MSBuild `ToyArtBuildClient`  | the command and folder; run `deno task build` in `client/` to see the error         |
| TAE9707 | Built client missing    | MSBuild publish / embed      | the expected `index.html` path                                                      |

Every code has a `docs/errors.md` heading with What / Why / Fix (ADR 0027). The TS catalog lives
in `tools/toolchain/toolchain_errors.ts`; `packages/engine/src/errors_catalog_test.ts` learns the
tools catalog and checks that every `Code="TAE97nn"` in the targets file has a heading.

Implementation note (stream A): `toolchain_errors.ts` cannot import `@toyart/core` (it ships in
the package), so it has its own `defineErrors` with the same message shape, returning
`ToolchainError` (`code`, `title`, `docs`). The catalog `toolchainErrorTemplates` lists all seven
codes (also the four only MSBuild raises), so the docs headings and the catalog stay one-to-one;
the catalog test checks that every `Code="TAE97nn"` in the targets file has the catalog's title as
its message prefix. The ADR 0055 note "96xx–97xx reserved for the editor" now reads 96xx only.
`doctor.ts` also exports `runDoctor(environment)`, `checkDeno`, `checkDotnet`, `parseDotnetSdks` and
`SYSTEM_ENVIRONMENT` (the testable seams of §5).

---

## 9. Tasks

| Task                       | Command / meaning                                                                            |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| `deno task doctor`         | `deno run --allow-run --allow-env tools/toolchain/doctor.ts`                                 |
| `deno task template:smoke` | `deno run -A tools/template/template_smoke.ts [--mode run\|aot\|all]` (default `all`; §10.2) |
| `deno task codegen`        | + `tools/toolchain/client_import_map.ts`; `codegen:check` likewise                           |
| `deno task check`          | + the template client (§6.4)                                                                 |
| `deno task fmt`/`lint`     | + `templates/content/toyart-game/client/` (excluding `.toyart/`, `dist/`, `node_modules/`)   |

---

## 10. Tests and CI (QA-15)

### 10.1 Exit criteria → tests

| Exit criterion (milestone page)                                       | Test                                                                                                                           |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| QA-15: new, build, `deno task check`, `dotnet run`, first Frame       | `template_smoke.ts --mode run` in CI job `template`                                                                            |
| Second build copies no files                                          | smoke: mtimes of every file under `client/` (excluding `node_modules/`, `dist/`) equal before and after; `client_sync_test.ts` |
| Managed block matches the engine's import map                         | smoke: managed entries equal root `deno.json` imports; `client_import_map_test.ts`, `applyManagedImports` tests                |
| `dotnet publish -r linux-x64` gives one AOT binary serving the client | `template_smoke.ts --mode aot` in CI job `template-aot` (`server:smoke` on the Game binary)                                    |
| Deno missing → early DEV-21 failure                                   | smoke: `dotnet build` with a PATH without Deno exits non-zero with `TAE9701`; doctor tests with fakes                          |
| Engine repo still builds on source                                    | existing `dotnet`, `aot`, `e2e` jobs unchanged and green (DevHost imports the targets, §7.3)                                   |

### 10.2 `template_smoke.ts`

Runs in a fresh temp folder with `NUGET_PACKAGES=<temp>/nuget`, `DOTNET_CLI_HOME=<temp>/dotnet`
and `DOTNET_NOLOGO=1`:

1. `dotnet pack -c Release -o <temp>/feed` (repo), `dotnet new install <feed>/ToyArtEngine.Templates.<v>.nupkg`
   (with `--debug:custom-hive <temp>/hive` so the user's template list is untouched).
2. `dotnet new toyart-game -n SmokeGame --engine-source <feed>` (`--debug:custom-hive` again).
3. `run` mode: `dotnet build SmokeGame/Server` (sync happens) → check §4 effects and I3 → record
   mtimes → second `dotnet build` → mtimes equal (I2) → `deno task check` in `client/` →
   `dotnet run --project SmokeGame/Server --urls http://127.0.0.1:<free>` (Development) → wait for
   `/healthz` → Playwright (chromium, SwiftShader flags as in the e2e harness) opens the page and
   waits for `window.__toyart.state().ready === true` with no console errors → stop the process
   tree → `dotnet build` with Deno removed from PATH (after deleting the stamp) fails with `TAE9701`.
4. `aot` mode: `dotnet publish SmokeGame/Server -c Release -r <rid of the runner> -o <temp>/publish`
   → `deno task server:smoke <temp>/publish/SmokeGame.Server[.exe]` (index.html, headers,
   readiness, TAE8501 negative run).

Pure helpers (argument parsing, PATH filtering, mtime snapshots and diffs, managed-entry
comparison) live in `template_smoke_checks.ts` with unit tests (in `deno task test`). The smoke
itself is not part of `deno task test` or `deno task ci` (it needs the .NET SDK and minutes).

Implementation note (stream C): the repo `dotnet pack` runs with the normal `NUGET_PACKAGES`
and `DOTNET_CLI_HOME` (the CI jobs cache `~/.nuget/packages` for exactly that restore); every
step on the generated Game (`dotnet new install` onwards) runs with the isolated folders, which
is where a stale 0.1.0 could come from. The script adds two debugging flags, `--dry-run` (print the
steps of the mode, run nothing) and `--keep` (leave the temp folder in place and print its path).
`dotnet` is resolved to an absolute path from the original PATH, so the Deno-missing build can
drop every PATH folder that holds a `deno` executable without losing `dotnet`. `dotnet run`
gets the URL after `--` (`dotnet run --no-launch-profile --project … -- --urls …`) with
`ASPNETCORE_ENVIRONMENT=Development`, and the browser step first waits for `GET /` to serve
`index.html` through the Dev Proxy (Vite may still be starting after `/healthz` answers). No
`deno install` runs in `client/` before `dotnet run`: `deno task check` has already installed the
npm packages (`nodeModulesDir: auto`). The `aot` mode imports `runNegativeSmoke` and
`runPositiveSmoke` from `tools/server/aot_smoke.ts` instead of spawning `deno task server:smoke`
(same checks). In mode `all`, both paths share one generated Game.

Implementation note (review): the browser step has one overall budget of 210 s (`dotnet run`
start at most 150 s, Vite through the Dev Proxy at most 90 s, `page.goto` and the first Frame at
most 90 s each, every wait shortened to the time left), so a hang fails in the script, with the
Game server output, before the 10-minute job limit. The Game server's stdout and stderr are also
echoed live as `[game] ` lines, so a job GitHub cancels still shows them. The helpers
(`createLinePrefixer`, `timeoutWithin`) live in `tools/template/smoke_output.ts`.

### 10.3 CI (`.github/workflows/ci.yml`; every job keeps `timeout-minutes: 10`)

- New job **`template`** (ubuntu-latest): checkout, setup-deno v2.9.5 (cache), `deno install
  --frozen`, setup-dotnet (global.json), NuGet cache for the repo restore only, `deno task
  e2e:install`, `deno task template:smoke --mode run`.
- New job **`template-aot`** (ubuntu-latest): as above without Playwright, plus the AOT
  prerequisites (`clang zlib1g-dev`), `deno task template:smoke --mode aot`.
- Durations are recorded in the milestone page (**VERIFIED** after the first CI run).

### 10.4 Other tests

- `client_sync_test.ts`: first sync copies and stamps; equal stamp → no write (mtimes); changed
  version → full replace (a removed engine file disappears); read-only source files; JSONC
  input; unparseable `deno.json` → TAE9705 with line and column; managed key rules of §4.3
  (stale `@toyart/x` removed, Game keys and order kept, jsx options set, others kept).
- `client_import_map_test.ts`: every package export appears; subpaths (`@toyart/engine/vite`,
  `@toyart/engine/preact`) included; no test-only dependency; the committed file is current.
- Packaging test (TS, reads the csproj globs or a packed listing): every relative import of a
  packed file is packed (§7.2).
- `versions_test.ts`: `compareVersions`; the version equalities of §5.
- C#: none new (the targets are exercised by the smoke test); existing tests stay green.
- The template client has one headless test (`client/src/*_test.ts`) starting the Game with
  `createGame({ headless: true, … })` and stepping a few Ticks (shows Game Developers the pattern;
  QA-16 owns the full test kit later).

---

## 11. Implementation streams; ADRs; doc updates; terms; risks

### 11.1 Streams and file ownership (parallel; disjoint files)

| Stream                             | Owns                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A** Client package and toolchain | `server/src/ToyArtEngine.Client/**`, `tools/toolchain/**`, the DevHost csproj (§7.3), the generated `templates/check.deno.json` (§6.4), root `deno.json` tasks `doctor` and the `codegen`/`codegen:check` additions, the `errors_catalog_test.ts` addition, `docs/errors.md` TAE97xx                                                                                                                                                                                     |
| **B** Template and Vite helper     | `templates/**` (except `templates/check.deno.json`), `packages/assets/vite/toyart_vite.ts` (+ test, mod export), `packages/engine/vite.ts`, `apps/sandbox/vite.config.ts`, `apps/demo/vite.config.ts`, `tools/assets/projects.ts`, root `deno.json` `check`/`fmt`/`lint` additions; the template's committed `client/deno.json` managed entries are written by running stream A's `applyManagedImports` at integration (B commits a placeholder with the current values) |
| **C** Smoke test and CI            | `tools/template/**`, root `deno.json` task `template:smoke`, `.github/workflows/ci.yml` jobs `template` and `template-aot`                                                                                                                                                                                                                                                                                                                                               |
| **D** Docs                         | `CONTEXT.md`, `docs/architecture/overview.md` (Game repo section), `docs/features.md` status rows, `server/src/ToyArtEngine.Client/README.md` is A's; D owns `templates/README.md` if present, `CONTRIBUTING.md`, the roadmap page draft, `AGENTS.md` (commands: doctor, template:smoke; Definition of done adds `deno task template:smoke`), `.claude/skills/milestone/SKILL.md` (Verify step adds the generated-Game check)                                            |

Shared edits to root `deno.json` (A: doctor, codegen; B: check, fmt, lint; C: template:smoke) are
merged at integration.

### 11.2 New ADRs (next free number 0061)

- **0061** Client Sync: a versioned copy by a Deno script and key-owned managed imports.
- **0062** Games build and publish through the `ToyArtEngine.Client` targets; the engine repo
  imports the same targets.

### 11.3 Doc updates

`docs/architecture/overview.md` §10 (Game project tree: `toyart.project.ts`, `vite.config.ts`
with `toyartVite`, `global.json`, `AGENTS.md`), `CONTEXT.md`, `docs/features.md` statuses for
DIST-01, DIST-02, DIST-03, DIST-05, DIST-09, DIST-12, DEV-21, QA-15, the package READMEs, the
root `README.md` (Game quick start), the milestone page.

### 11.4 New terms (`CONTEXT.md`)

- **Managed Imports**: the entries of a Game's `client/deno.json` that Client Sync owns: every
  `@toyart/*` key and the engine's npm pins. _Avoid_: managed block, generated imports.
- **Engine Stamp**: `client/.toyart/engine.stamp`, the package version of the last Client Sync.
- Update **Client Sync**: it also rewrites the Managed Imports, and runs only when the Engine
  Stamp differs.

### 11.5 Risks carried into implementation

- `_IsPublishing` timing on SDK 11.0.100 (§0.1): fallback is `BeforeTargets="PrepareForPublish"`
  plus a second compile, recorded as an Implementation note.
- Vite started by the Game server needs npm packages installed; first `deno task dev:vite` with
  `nodeModulesDir: auto` installs them. The smoke run MAY run `deno install` in `client/` first if
  the first start exceeds the readiness timeout; record which.
- CI time of the `template` job (pack + restore + npm install + Playwright install): if over
  10 minutes, split the browser run into its own job.

---

## 12. Deferred to later milestones

- Asset import, catalog and schema tools for Games (`deno task assets:import` in a Game): with
  the editor (M08) or a tooling step after it; the template ships imported content until then.
- Template variants (DIST-06, M16), Docker image and deploy guides (M17), lockstep release
  versions and publishing to nuget.org (DIST-07, DIST-08, M17), Game-side protocol codegen
  (NET-24, M10; the template leaves room for `protocol/schema.ts`), the Game test kit (QA-16).
