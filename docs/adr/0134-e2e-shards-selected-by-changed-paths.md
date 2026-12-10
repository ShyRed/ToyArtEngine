# 0134. E2e shards are selected by changed paths inside the plan job

- Status: Accepted
- Date: 2026-12-10

## Context

Every pull request runs all of about 55 e2e shards, including a docs-only change. ADR 0130 rejected
workflow-level path filters, because a required workflow skipped by `on.paths` stays pending
forever. It left selection by path to inside the `E2E plan` job, behind the CI gate.

The e2e tests load the built sandbox and demo in a browser. A change to any engine package can
therefore affect any shard, even though the test files do not import it.

## Decision

- **Selection.** On a pull request, `E2E plan` lists the changed files against the base commit and
  selects, for each file, the first of these that applies:
  1. The shards whose e2e files import the file, from the static import graph of
     `apps/sandbox/e2e/*.e2e.ts` built with `deno info --json`.
  2. The first matching rule of the **Shard Path Table** (`apps/sandbox/e2e/ci_paths.ts`), which
     can say "none".
  3. Every shard.

  The selection is the union over all changed files.
- **Rules.** They cover only paths whose effect is known:
  - Docs and Markdown select nothing.
  - `server/**` selects the shards that run the DevHost.
  - `templates/**` selects nothing; the template jobs cover it.
  - Tool folders select their own shards.

  Engine packages, apps, protocol, schemas, lock files and workflows match no rule, so they run
  every shard.
- **Full runs.** Pushes to `main`, the nightly run and dispatches without `shards` always run every
  shard.
- **The gate.** When nothing is selected the `e2e` job is skipped. The CI gate counts that as
  passed and says so in its summary.

## Consequences

Positive:

- Docs-only and server-only pull requests get a verdict in minutes, without e2e load.
- The import graph keeps helper changes precise without a hand-kept list.

Negative:

- A missing rule can skip a shard that a change affects. The fallback to every shard for unknown
  paths, and full runs on `main`, bound the damage to one merge commit.
- The plan job needs the full history (`fetch-depth: 0`) and `deno info`, which adds seconds to
  every run.

## Alternatives considered

- **`on.paths` filters.** Rejected in ADR 0130: a required check would stay pending.
- **Per-package shard ownership.** The browser loads every package, so the mapping would claim a
  precision it does not have.
