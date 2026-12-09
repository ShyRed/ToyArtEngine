# 0130. One CI gate reports every failure; wall-clock budgets leave the pull request checks

- Status: Accepted
- Date: 2026-12-09

## Context

M21 needed about twelve CI rounds of 35 to 45 minutes each. Most rounds surfaced one new failure:

- **One failure per round.** A shard stopped at its first failing step or timed out, and the
  failure had to be dug out of job logs by hand.
- **Wall-clock assertions.** Load budgets in ms, a 1 s cross-client latency, beat lateness and
  long tasks failed on 4-CPU GitHub runners that render with SwiftShader. Published measurements
  of shared CI runners show a 3 to 17 % coefficient of variation, with 2× outliers between VMs.
- **Baselines.** A new QA-04 case without a baseline failed, so a red run was needed just to
  produce the PNGs that `deno task visual:accept` then took from its artifacts.

The research behind this decision surveyed engine and browser test infrastructure, flaky-test
practice and CI tooling. Its recommendation was to separate correctness from timing and to report
every failure of a round at once.

## Decision

- **One verdict: the `CI gate` job.**
  - It needs every other job of `ci.yml`. It reads each e2e shard's `e2e-report-<shard>`
    artifact, plus the logs of failed jobs that left no report (a timeout's last running test
    comes from the log).
  - It writes the **CI Failure Report**: a job summary and the `ci-failures` artifact with
    `failures.json`, listing every failed, flaky, quarantined and cut-off test with the command
    that reruns it.
  - It fails when a job that is not advisory failed, was cancelled or timed out. It is the one
    check a branch rule needs to require.
- **Every check runs.**
  - The deno job runs each `ci:static` command as its own step (`if: !cancelled()`).
  - The e2e runner writes a JUnit report and `e2e-result.json` per shard, including runs that
    fail before the tests.
- **Wall-clock budgets report on pull requests and are enforced nightly.**
  - `checkTimingBudget` (`apps/sandbox/e2e/timing_budget.ts`) replaces each millisecond assert.
  - With `TOYART_E2E_TIMING=report` (pull requests, pushes, dispatches by default) it records the
    budget in `timing.jsonl`, and the gate lists the ones over their limit. The nightly scheduled
    run enforces them.
  - A test asserts the deterministic part itself (a revision, a beat number, a resumed seat) and
    times only the latency.
  - Counts stay gating on every run: draw calls, programs, pipelines, heap and bundle sizes.
  - The calibrated benchmarks are advisory on pull requests and gate on `main` and nightly.
- **One isolated retry.**
  - A failed e2e test reruns once, alone in a fresh `deno test`, while its shard is under five
    minutes old. A test that passes then is reported as **flaky** and does not fail the shard.
  - The **Quarantine List** (`apps/sandbox/e2e/quarantine.json`) names known-flaky tests with a
    reason and a date. They keep running, and their failures are reported, not failed.
- **A new visual case is "new", not failed.**
  - Without a baseline, a case still has to capture the same twice and pass its probes and
    budgets.
  - The **Accept visual baselines** workflow (`visual-accept.yml`, dispatched with a run id)
    commits that run's captures, then dispatches CI. It accepts only runs of the branch tip, from
    this repository.
- **Targeted reruns.**
  - The e2e matrix is planned from `apps/sandbox/e2e/ci_shards.ts`.
  - A `workflow_dispatch` can name shards (the other jobs skip), a `deno test --filter`, and a
    repeat count for a flake hunt.
- **The llvmpipe trial.**
  - One advisory shard runs `look-glade-high` with ANGLE on Mesa's llvmpipe instead of
    SwiftShader, to compare shader compile and Frame times.
  - Every Chromium shard first checks its WebGL2 renderer string (`TOYART_E2E_RENDERER`), so a
    silent fallback cannot mislead.

## Consequences

Positive:

- A round shows every failure, in one place, with machine-readable rerun commands that agents can
  act on. Rerunning one shard or one test takes minutes, not a full round.
- Runner noise no longer fails correctness checks. Timing regressions still surface: in the gate's
  summary on every run, and as failures in the nightly run.
- A new visual case lands without a red run. Accepting it is one dispatch.

Negative:

- A timing regression can merge if nobody reads the summary. The nightly run catches it a day
  later.
- Retries can hide a real race. The summary lists every flaky test, and a newly flaky test needs
  a look at the diff before it is quarantined.
- Every e2e job now waits for the short `E2E plan` job.

## Alternatives considered

- **GPU runners.** They cost per minute even for a public repository and need a paid
  organization. Self-hosted runners are unsafe for a public repository's pull requests. Deferred
  until the llvmpipe trial and the M23 work are measured.
- **Playwright Test's runner** (blob reports, `retries`). The e2e suite runs on `deno test` with
  the Playwright library, so the same behaviours are built on Deno's JUnit output instead of
  switching runners.
- **Path-filtered workflows.** A required workflow skipped by `on.paths` stays pending forever.
  Selecting shards by changed paths is left to M23, inside the plan job, behind the gate.
