# 0117. Performance budgets live in one file; CI checks calibrated benchmarks and bundle baselines

- Status: Accepted
- Date: 2026-12-07

## Context

`docs/features.md` names performance budgets (PERF-01 to PERF-04) and asks CI to fail on a
regression of more than 10 % of any benchmark or bundle size (PERF-11, QA-08). Before M18 the
numbers lived only in prose. `deno bench` ran 23 bench files but compared them to nothing, and
`check:bundle` enforced only an absolute growth cap of the eager entry since M05. GitHub's shared
runners differ from run to run by more than 10 % in raw wall-clock time, so a plain threshold on
milliseconds would fail at random.

## Decision

- **One budget file**, `tools/perf/budgets.json` (canonical JSON, `type: "perfBudgets"`,
  formatVersion 1), read only through `tools/perf/budgets.ts`. It holds the PERF limits
  (hand-edited), the bundle baselines per app and group (`eager`, `core`, `total`, gzip bytes)
  and the benchmark baselines.
- **Bundles:** `deno task perf:check` in `ci:static` fails when a group is more than 10 % above its
  baseline, or when the engine core (every chunk except three.js, Rapier and the editor) is above
  PERF-03's 1.5 MB. Build output is deterministic, so `perf:accept` may run locally.
- **Benchmarks are calibrated.** Each run also measures a fixed calibration workload; a bench is
  stored and compared as its mean divided by the calibration mean of the same run. A bench over
  the limit is rerun alone and fails only if the rerun is also over. Server benchmarks (a console
  project) do the same with a managed calibration workload, and two of them also have absolute
  PERF-04 limits.
- **Baselines come from CI.** The `bench` job uploads its ratios; `bench:accept` writes them into
  the budget file. A bench without a baseline is reported and passes.
- Real-GPU frame budgets cannot run in CI. The fps probe checks them on the reference machine,
  and the results are recorded on the milestone page. CI checks what it can measure
  deterministically: draw calls, triangles, load time under throttling, short soaks and memory
  sessions.

## Consequences

Positive:

- Every PERF number has one home and a checker; a budget change is a reviewed diff.
- Calibration plus a confirmation rerun makes a 10 % rule usable on shared runners.

Negative:

- A real 10 % slowdown that also slows the calibration workload (for example a V8 regression)
  goes unnoticed; the absolute server limits and the probe catch only the large cases.
- Baselines need a CI round trip after an intended change.

## Alternatives considered

- **Raw millisecond thresholds.** Flaky on shared runners.
- **Comparing against `main` in the same job.** Doubles the job time and still shares a noisy
  machine.
- **Instruction counts.** Not available for V8 or .NET JIT code without native tooling.
