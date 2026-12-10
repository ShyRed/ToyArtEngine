# 0132. Warm e2e opens reuse one Generation Cache per shard; no prewarm job, no CI copies of Levels

- Status: Accepted
- Date: 2026-12-10

## Context

A cold open of a Look Target at `high` takes 93–350 s on SwiftShader. Every e2e page starts with an
empty IndexedDB, so every visual case, frame-budget case and look check of a Level pays the cold
generation again. In the runs before M24, the slowest shards (`visual-7`, `frame-budget-2`) took
8.1–8.3 minutes, 93–95 % of it inside `deno task e2e`.

M23 offered two ways out:

- A prewarm job that builds a Generation Cache snapshot once per run and seeds it into every
  browser profile.
- Reduced CI copies of each Look Target.

## Decision

- **Rebalance first.** Shards are split by measured case time (`shard_weights.json`) instead of by
  case count.
  - Visual cases go from 10 to 12 shards, frame-budget cases from 5 to 6.
  - A shard over 8 minutes is reported on pull requests and fails the nightly run.
- **One Generation Cache per shard for warm opens.** E2e files that open a Look Target for a warm
  check share one browser context per test process. The second and later opens of a Level read
  their bakes, Impostors and Toy Figures from IndexedDB.
  - Cold checks keep fresh contexts and `?nocache=1`.
  - The cache key already contains the backend and the engine version (ADR 0126).
- **Safety test.** One visual case captured cold and then warm in one context must give identical
  pixels.

## Consequences

Positive:

- No job is added to the critical path, and no shard depends on another job's cache.
- Baselines and budgets keep testing the real Look Targets.

Negative:

- Case order inside a shard now matters for time, though not for results: the first open of a Level
  is cold.
- A bug where cached output differs from fresh output would hide in warm cases. The cold-versus-warm
  capture test is the guard.

## Alternatives considered

- **A prewarm job before the e2e matrix.** It puts 4–5 minutes in series on every run and couples
  every shard to one job. Seeding IndexedDB into Playwright contexts also needs a script that every
  page runs before the engine starts.
- **Small CI copies of the Look Targets.** The baselines and frame budgets exist to test the real
  Levels. Copies would need their own baselines and would drift from what Players load.
- **Only more shards.** It helps until a single Level's cold open fills a shard; the shared cache
  removes the repeated cold opens that cause it.
