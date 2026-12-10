# 0136. Pull requests run a smoke tier of e2e shards; no check fails on runner speed

- Status: Accepted
- Date: 2026-12-10
- Supersedes: the pull request e2e scope of [0134](0134-e2e-shards-selected-by-changed-paths.md)
  and the nightly timing rule of [0130](0130-ci-gate-and-correctness-without-timing.md)
  (everything else in both stands)

## Context

After M24 a pull request ran about 73 jobs, 55 of them SwiftShader e2e shards, in about 18
minutes. Milestones still needed four or more CI rounds of trial and error. Almost every red run
came from the speed of the runner, not from an engine bug. Two examples from the last M24 run:

- **A raw heap peak.** The soak's "browser heap max ≤ 512 MB" check took the peak of raw
  `usedJSHeapSize` readings, which hold whatever garbage the last collection left. The same code
  measured 424 MB in one run and 527 to 605 MB in the next.
- **A wall-clock ceiling.** A slow runner pushed `look-load` past the 2-minute default timeout of a
  wait on its load report, and then its job into the 10-minute cap.

ADR 0130 moved Timing Budgets out of pull request verdicts, but the nightly run still enforced
them and failed a shard over 8 minutes (TAE9725), so a slow runner still turned `main` red. ADR
0134 narrowed the shards by changed paths, but any engine change still selected all of them.

## Decision

- **Shard tiers.** Each shard in `apps/sandbox/e2e/ci_shards.ts` has `tier: "pr" | "full"`, and
  its `why` gives the reason for the tier.
  - A pull request plans only the `pr` tier, the **smoke tier**: `capture-hello-quality` (the
    sandbox's first Frame without console errors), `rooms` (the real socket and Rooms),
    `visual-smoke` (five reference QA-04 cases through `TOYART_VISUAL_CASES`), `editor` and
    `demo`.
  - Pushes to `main`, the nightly schedule and `workflow_dispatch` plan every shard. A dispatch
    can still name any shards.
  - Path selection (ADR 0134) still runs on a pull request. It selects over every shard and keeps
    the smoke tier's, so a docs-only change runs no e2e, and an unknown path runs the whole smoke
    tier. There are still no workflow-level path filters.
- **Other jobs on a pull request.** The static checks, unit tests, C#, Native AOT, template and
  template smoke jobs, and the build and bundle checks still run. The calibrated benchmarks and
  the 64-bot soak run only on `main`, nightly and dispatches. The CI gate stays the one verdict;
  it passes a skipped job.
- **Nothing fails on wall-clock time.**
  - Timing Budgets are reported on every run, the nightly one included. `TOYART_E2E_TIMING`
    defaults to `report`, and `enforce` is left as an explicit opt-in for known hardware. The
    Timing History keeps the trend.
  - A shard over 8 minutes is a TAE9725 warning. `failures.json` version 3 drops
    `shardsFailingLimit`.
- **Nothing fails on a raw heap peak.** The soak's browser samples read the heap right after a
  full collection (CDP `HeapProfiler.collectGarbage`), and the budget check judges the peak of
  those live samples. The raw peak is reported but never judged. The budgets are unchanged.
- **Waits on engine signals get hang-guard ceilings.** These waits are on settle, ready, load
  reports, Remote Copies and held states, never on a sleep. Their limits are about 5 to 10 times
  the slowest CI time and only catch hangs. `settlePage` defaults to 300 s.
- **Job limits.** A pull request's e2e jobs keep 10 minutes. A full run's e2e jobs get 20, and the
  isolated retry's cutoff follows (300 s or 600 s). Every other job keeps 10.
- **New e2e tests** test only what needs a browser: rendering, input devices, the DOM, audio and
  the real socket. Everything else is headless.

## Consequences

Positive:

- A pull request gets one reliable verdict from five short e2e jobs plus the checks that do not
  depend on runner speed.
- `main` and the nightly run still exercise every browser set, the visual shards, Look Targets,
  the frame budgets, memory, the soak, and Firefox, WebKit, mobile and WebGL2. Their failures are
  correctness failures.

Negative:

- A regression that only a full-tier shard sees reaches `main` and shows up in its push run or
  the nightly run. To check before merging, dispatch the full set on the branch:
  `gh workflow run ci.yml --ref <branch>`.
- A look change shows on a pull request only through the five smoke cases. Accepting baselines
  needs a full run of the branch, because `visual:accept` takes every case. `visual-smoke`
  uploads its captures as `visual-smoke-captures`, which `visual:accept` does not take.
- A timing regression never fails a run. It shows in the gate's summary and in the Timing
  History's drift flags.
- The periodic full collections slow the soak's browser page a little. The soak does not check
  the browser's frame times.

## Alternatives considered

- **Keep every shard on pull requests and raise the retries.** Retries hide races, and the runner
  minutes stay the same.
- **Enforce timing on a dedicated runner.** That needs paid or self-hosted runners; ADR 0130
  deferred them.
- **Workflow-level path filters.** Rejected in ADR 0130: a required check would stay pending.
- **Raise the heap budget.** That loosens the check for a real leak and still depends on when the
  last collection ran.
