# 0003. Deno 2 as the frontend toolchain

- Status: Accepted
- Date: 2026-11-27

## Context

The TS side needs a package manager, formatter, linter, test runner, type checker, a dev server and a
bundler. The usual stack (Node + pnpm + ESLint/Biome + Prettier + Vitest + tsc) is many tools with many
configs, which is friction for both humans and agents.

## Decision

- Use **Deno 2** (currently 2.9.5, TypeScript 6.0) as the only TS runtime. Node.js is not required.
- Root `deno.json` declares the `workspace` (every `packages/*` and `apps/*` member) and an import map; npm
  dependencies use `npm:` specifiers pinned to exact versions.
- `deno fmt` and `deno lint` are the only formatter and linter. `deno test` runs unit tests.
  `deno check` runs strict TypeScript.
- **Vite** runs through Deno for the dev server and production bundles.
- Browser/E2E tests use **Playwright** through Deno's npm compatibility (fallback: `@astral/astral`).
- `deno task <name>` is the single command entry point (`dev`, `build`, `test`, `check`, `fmt`, `lint`,
  `codegen`).

## Consequences

Positive:

- One binary, one config file per package, built-in fmt/lint/test/check with zero plugins.
- Secure-by-default permissions and URL/`npm:` imports make dependencies explicit.

Negative:

- Some npm packages and Vite plugins assume Node; occasional compatibility workarounds.
- Smaller ecosystem knowledge than Node; agents may default to `npm`/`pnpm` commands and must be
  steered by `AGENTS.md`.
- Playwright under Deno is less battle-tested than under Node (hence the Astral fallback).

## Alternatives considered

- **Node + pnpm + Biome (or ESLint + Prettier) + Vitest.** Mature, but many tools and configs; requires
  Node on every machine.
- **Bun.** Fast, but Windows support and test/lint story were less complete for our needs.
