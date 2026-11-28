# 0038. Generators and procedural detail

- Status: Accepted
- Date: 2026-11-28
- Supersedes: for the range TAE79xx only, ADR 0027's rule that the first digit of a code names the
  owning package (the M04 world catalog keeps TAE7000–TAE7899).

## Context

PROC-12 (procedural micro detail for the Material Families) and the M03 Paper Cutouts and felt tufts
need seeded, versioned procedural code. PROC-01, the Generator contract, was planned for M11, but
these first consumers arrive in M03. ADR 0017 puts cosmetic generation in TypeScript on the client;
`docs/architecture/overview.md` planned `procgen` to depend on `assets`, and render must not grow
CPU-side texture generation for detail that a shader can compute. The error-code ranges of ADR 0027
give the first digit 7 to `world`, which has no catalog yet.

## Decision

- **PROC-01 lives in `@toyart/procgen`**, which imports only `@toyart/core` (worker-safe, no DOM, no
  three.js): `defineGenerator({ name, version, params, run(seed, params, input) })` and the Resource
  `generators` (`GeneratorRegistry`). A Generator is pure: the same seed, params and input give the
  same output within one build; it uses only core's seeded random.
- **Shipped Generators:** `cutoutOutline@1` (Paper Cutout outlines) and `scatterPoints@1` (felt tuft
  positions).
- **Render may import procgen** (layering: `render → core, style, procgen`). The `procgen → assets`
  edge stays a future edge (M11).
- **PROC-12 detail is GPU TSL in render**, one graph per Detail Recipe with its own version
  (`DETAIL_RECIPE_VERSIONS`); style tunes scale and strength through uniforms (ADR 0034). Baking
  detail to textures in workers is deferred to M11.
- **Error range TAE79xx belongs to procgen** (TAE7901 unknown Generator, TAE7902 invalid Generator
  or params, TAE7903 duplicate Generator).

## Consequences

Positive:

- The Generator contract exists before the M11 Generators, with real consumers to shape it.
- Detail costs no CPU time, no texture memory and no loading, and stays sharp at any distance.

Negative:

- PROC-01 lands earlier than its milestone (M11 reuses it unchanged).
- Detail recipes are shader code: a look change in a recipe bumps its version and its baselines.
- The 7xxx range is now shared by two packages (`world` 7000–7899, `procgen` 7900–7999).

## Alternatives considered

- **Detail as CPU-generated textures.** Memory per family and resolution, and a loading step.
- **Generators inside `@toyart/render`.** Not worker-safe and couples gameplay Generators to three.js.
- **A new first digit for procgen.** Every digit already belongs to a package.
