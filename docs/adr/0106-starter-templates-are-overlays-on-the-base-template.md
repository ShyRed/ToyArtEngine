# 0106. Starter templates are overlays on the base template

- Status: Accepted
- Date: 2026-12-06

## Context

DIST-06 adds `toyart-sidescroller`, `toyart-topdown` and `toyart-openworld` next to
`toyart-game`. The base template carries many shared files (build props, Client Sync targets,
toolchain doctor, Vite config, `Program.cs`, agent instructions). The milestone page warns that
three templates triple maintenance and asks to keep them thin.

## Decision

- Each starter folder `templates/content/toyart-<starter>/` holds its `.template.config/` and only
  the **overlay paths**: `client/src/`, `client/content/`, `client/toyart.project.ts`, `protocol/`,
  `Server/Rules/`, `Server/Generated/`, `Server.Tests/`, `README.md`. Everything else comes from
  the base template at pack time: `ToyArtEngine.Templates.csproj` packs every base file not under
  an overlay path into each starter's package folder.
- Every template uses `sourceName: "ToyGame"` and the same symbols, so shared files substitute the
  same way. A test checks that each starter has all overlay paths and nothing else.
- Starters use engine primitives, Kit Pieces and Recipes only (no binary assets) and share code
  through the engine (the gameplay kit, default Screens), not through copies.
- CI runs `template:smoke --template <name>` as a matrix, one job per short name.

## Consequences

Positive:

- One copy of the shared boilerplate; a fix to it reaches all four templates.
- Starters stay small enough to read in one sitting.

Negative:

- A starter is not a complete folder in the repository; reading one means reading the base too
  (the templates README says so).
- The overlay path set is fixed; a starter that needs to change a shared file changes it in the
  base for everyone, or the set must grow.

## Alternatives considered

- **Full copies per starter.** Triple maintenance.
- **One template with a `--starter` choice.** `dotnet new toyart-sidescroller` is the documented
  interface (DIST-06, ADR 0014), and conditional content in one template is harder to test.
