# 0133. Decide llvmpipe for the Chromium e2e shards by a measured rule

- Status: Accepted (2026-12-10): stay on SwiftShader; the trial shard and the `renderer` input are
  removed.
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
  - The rule was not met, so the shards stay on SwiftShader. The trial shard
    `llvmpipe-look-glade-high`, the `renderer` dispatch input, the Mesa install step and the visual
    report mode (`TOYART_VISUAL_COMPARE=report`) are removed from CI.
  - A later switch would land in its own pull request: the flags, the Mesa pins, and the
    re-accepted baselines reviewed as a contact sheet.
- **This record.** The measured numbers are in [Outcome](#outcome).

## Outcome

Measured on the M24 branch: SwiftShader run 48534793040 against the llvmpipe dispatch 48534801049.

- **Rule 1 held on the shards that could be measured.** Median `deno task e2e` time:
  - frame-budget: 188.5 s → 84.5 s (−55 %);
  - look plus frame-budget: 253 s → 125 s (−51 %).
- **Rules 2 and 3 could not be shown.** Under llvmpipe every visual shard stopped at the
  browser-setup check before any case ran. Capture determinism and the WebGPU backend were never
  observed.
- **Rule 4 is fragile.** Exact Mesa pins do not hold: the `-updates` packages get superseded.
- **llvmpipe exposed timing races that SwiftShader hides:**
  - a music zone against an explicit song;
  - flash captures starving the Luminance Guard;
  - a sampled environment regeneration;
  - a max-heap spike in the soak.
- **The decision.** The owner chose a leaner CI over another renderer trial.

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
