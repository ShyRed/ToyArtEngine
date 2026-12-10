# QA-04 visual baselines

Reference images of the sandbox reference Levels (STY-13) that `apps/sandbox/e2e/visual.e2e.ts`
compares every run against (QA-04, M03 contract §13.3 and §13.4, ADR 0037).

```text
manifest.json                    cases, capture settings, thresholds, budgets, browser
webgl2-swiftshader-linux/*.png   committed; produced by CI, accepted from its artifact
local/<backend key>/*.png        git-ignored; any other backend key (webgpu-gpu-windows, ...)
```

A **backend key** is `${backend}-${adapter}-${os}` from `__toyart.renderInfo()` and the test
runner's `Deno.build.os`, for example `webgl2-swiftshader-linux`. Pixels are only reproducible on
one backend, adapter, OS and browser build, so each key has its own baselines. CI (ubuntu,
Playwright's headless Chromium on SwiftShader) is the only producer of committed baselines;
`backends.required` lists the keys CI must have.

## What a case does

For each case of `manifest.json`, the runner opens
`/?level=<level>&quality=<quality>&renderer=webgl2&automation=1&paused=1&seed=1` at 640 × 360,
applies the case's `style` with `__toyart.setStyle`, steps 30 Ticks, settles (M24), captures with
`capturePixels({ deterministic: true })`, captures again (both must be byte-identical), then compares
against `<key>/<id>.png` (committed) or `local/<key>/<id>.png`.

- `expect: "match"` (default) passes when the comparator passes, every checklist pixel probe holds
  (`noPureBlack`, `heroReadable`, `gearReadable`) and the program and draw-call budgets hold.
  `programBudget` caps the live shader stages of the two reference Levels (raised to `low` 80 and
  `medium` 128 in M21, whose Level warm-up compiles every Quality-dependent pass); every case
  also fails on TAE2023, its Quality's pipeline budget (M21 contract §9.2, §17.2).
- `TOYART_VISUAL_CASES=<id>,...` runs only those cases (for a local rerun of one case).
- `expect: "differs"` is a **negative control** (all outlines off, the gear's outline off, soft
  shading). It has no PNG of its own and must **fail** the comparator against its `against` case.
  If it passes, the run fails with `comparator not sensitive: <id> matched <against>`. Its
  `differsAtMost` (`diffFraction`, `meanDeltaE`) caps how much it may differ and its `probesPass`
  lists probes that must still hold, so a blank or broken frame cannot pass as a difference.
- With `TOYART_VISUAL_REQUIRE` set (CI), every case must measure one of the listed backend keys;
  `deno task visual:accept` refuses captures the report marks unusable (not repeatable, logged
  errors) unless `--force` is given.

Results go to `apps/sandbox/e2e/out/visual/<key>/<id>/{expected,actual,diff,compare}.png` and
`apps/sandbox/e2e/out/visual/report.json`. CI splits the cases over parallel jobs
(`TOYART_VISUAL_SHARD=<index>/<count>`) and each job uploads that folder as a
`visual-regression-visual-<index>` artifact on every run (`if: always()`).

## Shards

Since M24 the 36 cases run in 12 shards, `visual-1` to `visual-12` (`VISUAL_SHARD_COUNT` in
`apps/sandbox/e2e/ci_shards.ts`). `apps/sandbox/e2e/visual_shards.ts` balances them by each case's
measured CI seconds in `apps/sandbox/e2e/shard_weights.json` (section `visual`, from the
`visual timing` log lines of CI run 48519627766; 90 s for a case without a weight), not by count:
the heaviest case goes first into the lightest shard, and a series (the Impostor fade) stays in
one shard. The estimates of that split are 194–208 s per shard; `look-glade-ultra` fills a shard
alone. `visual_shards_test.ts` keeps every shard under 6.5 minutes of `deno task e2e` (less about
40 s for the build and the browser) and fails on a case without a weight.

Within a shard the cases open their Levels in one shared browser context, so the Generation Cache
the first open of a Level and Quality fills makes the later opens warm (ADR 0132); each capture
runs inside `measureSettled`, which fails with TAE9052 when engine work landed during it
([performance.md](../../../docs/performance.md#settle-and-pending-work)).

A new case gets its weight from the first CI run that captures it: copy its `visual timing`
seconds into `shard_weights.json`.

The visual shards run on pushes to `main`, in the nightly run and in dispatches. A pull request
runs only the smoke shard `visual-smoke`: five reference cases (`VISUAL_SMOKE_CASES` in
`apps/sandbox/e2e/ci_shards.ts`, a negative control among them) through `TOYART_VISUAL_CASES`, and
only when a changed file needs it ([shard tiers](../../../docs/performance.md#shard-tiers-a-smoke-tier-on-pull-requests-adr-0136),
[path-selected shards](../../../docs/performance.md#path-selected-shards); ADR 0136).

## The comparator and its thresholds

`tools/visual/compare_images.ts`, pure TypeScript: an exact SHA-256 fast path, then OKLab per pixel,
a 3 × 3 binomial blur, and three rules. The algorithm is fixed; changing it is a baseline-format
change.

| Threshold         | Value | Why                                                                                                     |
| ----------------- | ----- | ------------------------------------------------------------------------------------------------------- |
| `pixelDeltaE`     | 0.035 | An OKLab ΔE of about 0.02 is just noticeable: quantization noise passes, a visible change fails         |
| `maxDiffFraction` | 0.3 % | 691 px of 640 × 360, below one outlined character (about 1 500 px)                                      |
| `maxTileFraction` | 6 %   | 61 px of a 32 × 32 tile: catches one lost gear outline or blob shadow when the global fraction is small |
| `maxMeanDeltaE`   | 0.006 | Catches a global grading drift below the pixel threshold                                                |

Two checks keep the thresholds honest: the synthetic lost-outline cases in
`tools/visual/compare_images_test.ts` and the single-object control `negctl-gear-outline-off`. If
either passes the comparator, lower `maxTileFraction` in the same PR until both fail (a manifest
change; the baselines are unaffected).

## Running locally

```sh
deno task visual              # build, preview, visual.e2e.ts only (TOYART_E2E=1 TOYART_E2E_ONLY=visual)
deno task visual -- --local   # also write missing baselines under local/<your key>/
```

A key without baselines reports "missing baseline" and still writes the actual PNGs. On a key in
`TOYART_VISUAL_REQUIRE` (CI sets `webgl2-swiftshader-linux`) a case without a baseline is a **new
visual case** (ADR 0130): it passes when it captures the same twice and its probes and budgets
hold, and fails otherwise. The CI gate's summary and `failures.json` list the new cases. A new case
never needs a red run.

## Reviewing and accepting a look change

1. Push. A pull request's CI fails only a changed smoke case (artifact `visual-smoke-captures`).
   To see every case, dispatch the full set on the branch: `gh workflow run ci.yml --ref <branch>`.
   That run fails the changed cases and lists the new ones.
2. Review `compare.png` (expected | actual | diff, differing pixels in red) of every changed case,
   and `actual.png` of every new one, in the full run's `visual-regression-*` artifacts. List the
   changed cases in the PR description.
3. `gh workflow run visual-accept.yml --ref <branch> -f run_id=<run id>`. The **Accept visual
   baselines** workflow (`.github/workflows/visual-accept.yml`) takes only a finished CI run of the
   branch tip, and that run must be a full one: `visual:accept` refuses a set that misses a case,
   and `visual-smoke-captures` is not one of its artifacts. It downloads every `visual-regression-*` artifact of that run and runs
   `deno task visual:accept` over them. Then it commits the PNGs and dispatches CI on the new
   commit.

Locally, the same takes three commands:

1. `gh run download <run id> --pattern "visual-regression-*" --dir <folder>`
2. `deno task visual:accept <folder>/visual-regression-*`. It merges the reports and copies
   `actual.png` of every `match` case of `webgl2-swiftshader-linux` here. It refuses any other
   backend key, and a set of artifacts that misses a case.
3. Commit the PNGs.

## When everything must be regenerated

The baselines depend on the browser setup recorded in `manifest.json`: the Playwright version
(`browser.playwright`, equal to the root `deno.json` import map) and the Chromium flags
(`browser.flags`, equal to `apps/sandbox/e2e/browser_flags.ts`). Any mismatch fails the run with
`browser setup changed: regenerate baselines (apps/sandbox/baselines/README.md)`. Changing either,
or the comparator algorithm, means: update the manifest, push, and accept every case from the next
CI artifact as above, in the same PR.
