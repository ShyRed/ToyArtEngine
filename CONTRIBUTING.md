# Contributing

Thanks for your interest in ToyArtEngine. The project is **pre-alpha**: APIs change between
milestones, and most work follows the [roadmap](docs/roadmap/README.md). Issues with bug reports,
questions and ideas are welcome. For larger changes, please open an issue first so we can agree on
the approach before you write code.

## Before you start

- [AGENTS.md](AGENTS.md) is the single source for commands, conventions and the definition of done.
  It is written for humans and AI agents alike.
- [CONTEXT.md](CONTEXT.md) defines the vocabulary; use its terms exactly in code, docs and commits.
- Features have stable IDs in [docs/features.md](docs/features.md); decisions are recorded as ADRs in
  [docs/adr/](docs/adr/README.md).

## Setup

You need [Deno](https://deno.com) 2.9.5+ and the [.NET SDK](https://dotnet.microsoft.com) 11.0.100+.
Node.js is not used.

```sh
deno task doctor            # checks the Deno and .NET SDK versions, with install instructions
deno task verify            # everything: TS checks + C# format check, build, tests
deno task format            # format TypeScript (deno fmt) and C# (dotnet format)
deno task dev               # sandbox through the DevHost at http://localhost:5080
deno task template:smoke    # packs the engine, generates a Game and builds, runs and publishes it
```

`deno task template:smoke` is how a change is checked the way Game Developers use the engine: it
packs every package into a temporary feed, runs `dotnet new toyart-game`, builds the Game twice
(the second build must copy nothing), runs `deno task check` in its `client/`, starts it with
`dotnet run` and waits for the first Frame in a browser, then publishes it as a Native AOT binary.
It needs the .NET SDK and a few minutes, so it is not part of `deno task verify`. The `aot` part
needs the platform's C++ toolchain (on Windows the Visual Studio C++ workload); without it, run
`deno task template:smoke --mode run`.

## Pull requests

- Keep a pull request to one concern, with tests for every behaviour change.
- `deno task verify` must pass; CI runs the same checks on Linux and Windows. A change to the
  packages, the `ToyArtEngine.Client` targets or the template also needs `deno task template:smoke`
  (CI runs it in the `template` and `template-aot` jobs).
- A pull request's CI runs the e2e smoke tier only; pushes to `main` and the nightly run run every
  shard. Before merging a change that full-tier shards cover (visual cases, Look Targets, frame
  budgets, memory, other browsers), dispatch the full set: `gh workflow run ci.yml --ref <branch>`
  (ADR 0136). Write a new e2e test only for what needs a browser (rendering, input devices, the
  DOM, audio, the real socket); test everything else headless.
- Update the docs that describe the changed behaviour (package `README.md`, `docs/features.md`
  status, `CONTEXT.md` for new terms, a new ADR for a decision that is costly to reverse).
- Describe the look of anything visual in the neutral terms of [docs/art-style/](docs/art-style/README.md).
  Do not name commercial games, franchises, publishers or characters as references.

## Releases

- **Every pull request with a user-visible change edits [CHANGELOG.md](CHANGELOG.md)** under
  `## [Unreleased]`, in the matching list (`Added`, `Changed`, `Fixed`, `Removed`, `Security`,
  `Breaking`). A breaking change also gets an Upgrade Page `docs/upgrading/X.Y.Z.md` (the template
  is in [docs/upgrading/](docs/upgrading/README.md)) linked from its `Breaking` entry.
  `deno task release:check` (part of `ci:static`) checks the file.
- **To release a version:**
  1. Move the `[Unreleased]` entries under a new heading `## [X.Y.Z] - YYYY-MM-DD` (or
     `## [X.Y.Z-pre] - YYYY-MM-DD` for a pre-release) and leave `## [Unreleased]` empty above it.
     A version heading is written only in the release pull request that tags it, never earlier.
  2. If `X.Y.Z` is new, bump `VersionPrefix` in `Directory.Build.props` and the `EngineVersion`
     `defaultValue` in every `templates/content/*/.template.config/template.json`, then run
     `deno task codegen` (it regenerates `ENGINE_VERSION`).
  3. Merge that pull request, then tag the merge commit `vX.Y.Z` or `vX.Y.Z-pre` (for example
     `v0.1.0-preview.1`) and push the tag: `git tag v0.1.0-preview.1 && git push origin v0.1.0-preview.1`.
- **The tag starts `.github/workflows/release.yml`** (ADR 0110): it checks the tag against
  `VersionPrefix` (TAE9711), builds, tests and packs once, smoke-tests a generated Game from the
  packed files, publishes to the staging feed (GitHub Packages), installs from there into a clean
  folder and smoke-tests again, pushes a stable version to nuget.org (Trusted Publishing, no
  stored key: the nuget.org policy trusts this workflow in the `release` environment, ADR 0116)
  and creates the GitHub release with the changelog section as notes.
  A pull request that changes the workflow, its Playwright install action, `tools/release/`,
  `tools/template/`, `Directory.Build.props` or the template or Client csproj (their pre-release
  pack targets) runs the first three jobs as a dry run.

## Changing persisted data

Levels, Prefabs, Animation Graphs and manifests are Data Documents that people and tools have
already written ([ADR 0042](docs/adr/0042-data-documents-canonical-json-and-migrations.md)). A
change that would make an existing file load differently needs a migration:

- **Every Component or format change ships a migration and a fixture.** Bump the Component's
  `version` (or the format's `formatVersion`), add the migration that upgrades the old data and
  declares the fields it moves or removes, and add a fixture in the old shape that a test migrates.
- **Defaults are data (rule R4).** Authored documents omit fields equal to their default, so changing
  a field default is a version bump whose migration writes the old default (`defaults`).
- **`componentVersions` is complete (rule R5).** Every document lists a version for every Component
  it uses, version 1 included; never rely on "missing means 1".
- **Renames keep old names working:** Components through `formerNames`, Prefab children through the
  Prefab's `renamed`, Assets through `formerIds` (documents) and `aliases` (sidecars). Run
  `deno task assets:import --migrate` to rewrite references to the new names.
- Run `deno task codegen` and `deno task assets:import` after such a change and commit the generated
  schemas, manifests and imported files; never edit them by hand.

## Commit messages

```text
Add Chunk Keys to Level documents

Levels are one Chunk each until Open World streaming lands, so the
key is derived from the Level's origin. The C# server reads the same
fixture, so both sides pack keys identically.

Co-authored-by: Name <email@example.com>
```

- **Subject:** imperative mood ("Add", not "Added"), at most 72 characters (aim for 50), no
  trailing period. Use the vocabulary of [CONTEXT.md](CONTEXT.md).
- **Body:** after a blank line, wrapped at 72 columns. Say what changed and why; the diff shows how.
- **Trailers** (`Co-authored-by:` and the like) go in one block at the very end, each person once.
- **Pull request titles** follow the subject rules, at most 65 characters, because GitHub appends
  `(#123)`.
- **Squash merges** get a message written for the history: the pull request title as the subject,
  a short summary of the whole change as the body, and one trailer block. Do not keep GitHub's
  default list of branch commits: it repeats every commit's trailers.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
