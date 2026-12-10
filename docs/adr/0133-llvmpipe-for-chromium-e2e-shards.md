# 0133. Decide llvmpipe for the Chromium e2e shards by a measured rule

- Status: Proposed (Accepted with the measured numbers when the M24 trial dispatch has run)
- Date: 2026-12-10

## Context

ADR 0130 added an advisory trial shard that runs `look-glade-high` with ANGLE on Mesa's llvmpipe
instead of SwiftShader. In the runs before M24 it took 100–159 s against 189–240 s for the same
shard on SwiftShader.

Switching renderers changes pixels, so every Chromium visual baseline would be re-accepted at once.
SwiftShader ships with the pinned Playwright Chromium. llvmpipe comes from the runner image's Mesa
packages.

## Decision

- **The trial.** A `renderer: llvmpipe` dispatch input runs every Chromium shard on llvmpipe, with
  visual comparisons in report mode.
- **The rule.** One such dispatch on the M24 branch is compared with the same commit's SwiftShader
  run. The shards switch only if all of these hold:
  1. The median `deno task e2e` time over the look, frame-budget and visual shards drops by at
     least 25 %.
  2. Every shard that runs WebGPU on SwiftShader still runs WebGPU, or it is WebGL2-only.
  3. A QA-04 case captured twice in one run, and in two runs, is identical.
  4. The Mesa packages can be pinned to exact versions in `ci.yml`.
- **The outcome.**
  - A switch lands in its own pull request: the flags, the Mesa pins, and the re-accepted baselines
    reviewed as a contact sheet.
  - Otherwise the trial shard is removed.
- **This record.** The measured numbers and the outcome are added here when the status becomes
  Accepted.

## Consequences

Positive:

- The renderer choice rests on numbers from this repository's own runs.
- Baseline churn happens once, reviewed, and never mixed with other visual changes.

Negative:

- A switch makes the baselines depend on Mesa as well as Chromium. A runner image update that
  changes Mesa would show up as a visual diff unless the pins hold.

## Alternatives considered

- **Switch now on the one-shard numbers.** One Level at one Quality is not enough evidence for 60
  shards.
- **GPU runners.** Still deferred, for the cost and security reasons in ADR 0130.
