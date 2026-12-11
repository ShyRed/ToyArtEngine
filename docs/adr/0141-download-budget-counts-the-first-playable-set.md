# 0141. The showcase download budget counts the First Playable Set from a real load

- Status: Accepted
- Date: 2026-12-10

## Context

PERF-13 limits each Starter Template and the demo to 3 MB gzip "up to the first playable Level":
engine code, content and fonts. `perf:check` measured gzip sizes of chunk groups (eager, core,
total). The demo's `total` group was already 3.09 MB, because it counts every lazy chunk, including
the generators, the audio runtime and Levels a first load never fetches. Static analysis cannot
know which dynamic imports and content files a first load triggers. That depends on the Level, its
Recipes, the Quality and the Game's Plugins.

## Decision

- **The First Playable Set** is every same-origin resource a production build fetches before its
  `firstPlayable` mark (the M21 load report), plus the document. `__toyart.loadReport()` lists the
  paths.
- **The measure** is the gzip size (level 9) of each of those files, read from `dist/`.
  Already-compressed formats (WOFF2, PNG, KTX2) count their file bytes. The result is the same on
  any server, compressing or not.
- **The limit** is `limits.download.firstPlayableGzipBytes` in `budgets.json`, 3 MB.
- **Where it runs:**
  - The demo's smoke e2e shard checks the demo.
  - `template:smoke --mode run` checks every template, since it already loads each generated Game
    in a browser.
  - `perf:check --download <report>` re-checks a saved report.
- The eager JavaScript cap (`check:bundle`) and the chunk-group baselines (`perf:check`) stay as
  they are.

## Consequences

Positive:

- The budget measures what a Player actually downloads to start playing, Level content included.
- It needs no knowledge of the bundler's chunk graph.

Negative:

- It needs a browser load, so it runs where one already runs (the demo smoke shard and the
  template smoke), not in `ci:static`.
- A change that fetches more during loading shows up only after a build and a load.

## Alternatives considered

- **Whole `dist` gzip.** Counts chunks a first load never fetches; the demo would fail on unused
  code.
- **Static reachability from the Vite manifest.** Misses content fetched by data (Levels, Recipes,
  Assets) and over-counts dynamic imports that never run.
- **Network transfer sizes from the browser.** They depend on the dev server's compression and
  caching, so the result changes from one environment to another.
