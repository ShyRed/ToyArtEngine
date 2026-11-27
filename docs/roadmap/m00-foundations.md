# M00 Foundations

**Status:** done · **Depends on:** - · **Features:** 12 · [Roadmap](README.md)

## Goal

A monorepo where both toolchains (Deno 2, .NET 11; see ADR 0023) build, test and pack from one command each, CI is
green, and the docs (vision, architecture, art style, features, roadmap, ADRs, glossary) tell humans and
AI agents what to build next. No engine features.

## Why now

Every later milestone assumes a green build, the package layout of `docs/architecture/overview.md` and
the shared vocabulary in `CONTEXT.md`. Agents write better code when `AGENTS.md`, feature IDs and ADRs
exist before the first line of engine code.

## Scope

| Area                  | Feature IDs                    | Notes                                                                                                                  |
| --------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Agent and human docs  | DEV-01, DEV-02, DEV-03, DEV-06 | `AGENTS.md` (+ one-line `CLAUDE.md`), `CONTEXT.md`, ADRs 0001 to 0022, code conventions                                |
| Type safety and tests | DEV-18, QA-01, QA-02           | Strict TS in every `deno.json`; nullable C#; one smoke test per side (`packages/core/mod_test.ts`, `server/tests/...`) |
| Protocol skeleton     | NET-02, DEV-19                 | `protocol/schema.ts` DSL (scalar fields), `protocol/codegen.ts` emits `*.g.ts` + `*.g.cs`, CI fails when stale         |
| One verify command    | DEV-23                         | `deno task verify` (TS + C#); see open questions                                                                       |
| Repo hygiene          | SEC-11, DIST-10                | Exact pins, `deno.lock`, central package management; DevHost and sandbox build from source                             |

Groundwork only (completed later): Native AOT publish of the DevHost in CI (SRV-22, QA-11 → M06),
`ToyArtEngine.Client` packaging project (DIST-02, DIST-03 → M07), `templates/content/toyart-game` stubs
(DIST-05 → M07).

## Deliverables

- Root configs: `deno.json` (workspace, import map, tasks), `global.json`, `Directory.Build.props`,
  `Directory.Packages.props`, `ToyArtEngine.slnx`, `.editorconfig`, `.gitattributes`.
- 14 stub packages `packages/<name>/` (`@toyart/<name>`, version `0.0.0`, `mod.ts`, `README.md`, `src/`).
- `apps/sandbox/` Vite app run through Deno; `server/` projects (Server, Protocol, Client, DevHost, tests).
- `.github/workflows/ci.yml`: Deno job, .NET job (build, test, pack), AOT publish job (linux-x64).
- `docs/`: `README.md`, `vision.md`, `architecture/overview.md`, `art-style/`, `features.md`, `roadmap/`, `adr/`.

## Exit criteria

- `deno task ci` passes on Windows 11 locally and on `ubuntu-latest` in CI.
- `dotnet build -c Release`, `dotnet test -c Release` and `dotnet pack -c Release -o artifacts/packages`
  pass; `artifacts/packages/` contains a `.nupkg` for every packable project.
- CI publishes `ToyArtEngine.DevHost` with `PublishAot=true` for linux-x64 and the binary is executable.
- Editing `protocol/schema.ts` without running `deno task codegen` makes `deno task codegen:check` fail.
- Every Must/Should feature in `docs/features.md` appears in exactly one milestone Scope (see
  [README](README.md#traceability)); every relative link in `docs/` resolves.

## Demo

`deno task dev` opens the sandbox showing the stub overlay ("engine features arrive in M01");
`dotnet run --project server/hosts/ToyArtEngine.DevHost` answers `GET /api/health`.

## Dependencies

None.

## Risks / open questions

- **Verify task.** Task names follow the scaffold: `deno task ci` (TS side), `deno task check` (type
  check only), `deno task codegen` / `deno task codegen:check` (protocol), and DEV-23's
  `deno task verify` (`deno task ci` + `dotnet format --verify-no-changes` + `dotnet build` +
  `dotnet test`); `deno task format` formats both sides. Resolved in the scaffold.
- **Automated update PRs (SEC-11).** Dependabot covers NuGet and GitHub Actions but not Deno import maps;
  decide between Renovate and a scheduled `deno outdated` job.
- Native AOT on Windows needs the MSVC C++ build tools; document in `AGENTS.md` or rely on CI only.

## Related ADRs

[0001](../adr/0001-record-architecture-decisions.md), [0002](../adr/0002-single-monorepo.md),
[0003](../adr/0003-deno-frontend-toolchain.md), [0009](../adr/0009-csharp-native-aot-backend.md),
[0010](../adr/0010-schema-first-messagepack-protocol.md), [0014](../adr/0014-nuget-only-distribution.md)
