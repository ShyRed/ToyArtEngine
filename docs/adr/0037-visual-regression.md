# 0037. Visual regression

- Status: Accepted
- Date: 2026-11-28

## Context

QA-04 asks CI to compare every reference Level × Quality Preset to a baseline with a perceptual
threshold and to upload the diffs. CI has no GPU: Playwright's headless Chromium renders through
SwiftShader WebGL2. Probes showed that a fixed Frame count on one machine and one browser build is
bit-identical across runs and launches, but different Chromium flags, backends or adapters change
the pixels, and wall-clock time inputs (TSL `time`, film grain nodes, temporal AA/AO) break
determinism. A loose threshold would hide exactly the regressions the toy look depends on: a lost
1 px outline or a missing blob shadow.

## Decision

- **Committed manifest.** `apps/sandbox/baselines/manifest.json` fixes the cases (each reference
  Level × `low`/`medium`/`high`, a 50/50 blend, three Negative Controls), the capture (640 × 360,
  30 Ticks, device scale 1), the thresholds, the program and draw-call budgets and the Playwright
  version. `apps/sandbox/e2e/browser_flags.ts` pins the Chromium flags. Any mismatch fails the run
  with "browser setup changed: regenerate baselines".
- **Deterministic capture.** `capturePixels({ deterministic: true })` renders the same pipeline the
  player sees, through a capture target of the capture size, after a warm-up; all time inputs come
  from the Tick. Each case is captured twice and both captures must be byte-identical.
- **In-repo OKLab comparator** (`tools/visual/`): exact SHA-256 fast path, then a 3 × 3 binomial
  blur and per-pixel OKLab ΔE; a case fails when more than 0.3 % of pixels exceed ΔE 0.035, when
  more than 6 % of the worst 32 × 32 tile does, or when the mean ΔE exceeds 0.006. Synthetic
  sensitivity tests (including a 1 px outline at the capture size) keep the thresholds honest.
- **Negative Controls** (all outlines off, the single gear outline off, soft shading) must fail the
  comparator against their reference case; if one passes, the run fails ("comparator not
  sensitive").
- **Checklist pixel probes** (`noPureBlack`, `heroReadable`, `gearReadable`) run on every matching
  case.
- **Baselines per backend key** `<backend>-<adapter>-<os>`. Only `webgl2-swiftshader-linux` is
  committed, accepted from the CI artifact with `deno task visual:accept`; other keys are local and
  git-ignored (`deno task visual -- --local`). Diffs go to `apps/sandbox/e2e/out/visual/` and CI
  uploads them on every run (`if: always()`).

## Consequences

Positive:

- Tight thresholds are possible because the capture is reproducible; one lost outline fails.
- Changing the browser setup can never silently invalidate the baselines.
- Developers on any machine can keep local baselines for their own backend.

Negative:

- Only SwiftShader WebGL2 is guarded in CI; the WebGPU path relies on local runs until a GPU runner
  exists.
- Every Playwright or flag upgrade means re-accepting all baselines from a CI artifact.

## Alternatives considered

- **pixelmatch-style RGB diff with a loose threshold.** A new npm dependency, and RGB differences
  do not match perceived differences.
- **One baseline set for all backends.** Pixels differ per backend and adapter; thresholds would
  have to be too loose.
- **Baselines produced on developer machines.** Not reproducible in CI.
