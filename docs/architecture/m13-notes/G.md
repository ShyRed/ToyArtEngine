# M13 implementation notes: stream G

Deviations from and additions to [the M13 contract](../m13-runtime-api.md) made by stream G (apps,
template, tools, CI, docs). Folded into the contract's "Implementation notes" at integration.

## Content

- Implementation note (G): every shipped Level document (sandbox, demo, template) is rewritten to
  format v5 by `deno task assets:import --migrate`; the seed's "migrate before comparing" steps in
  `committed_documents_test.ts`, `demo_levels_save_test.ts` and `assets_demo_test.ts` are now
  no-ops and can stay.
- Implementation note (G): `openworld.sample` (sandbox) and `openworld.meadow` (template) use
  `terrain@1` (`baseHeight` below 0 so hills dip under `seaLevel` 0, `sandBelow` for shores) and
  `placements@1` without a layout (`where` omitted = anywhere), so houses, trees and rocks may also
  stand on the shore or under water. The houses are placements with `recipe` `house.cottage` /
  `house.tower` (the M11 grammar buildings) and box proxies. The Recipes are validated by
  `assets:import` only: no C# test reads shipped content, so their critical params are first
  checked by the server at integration (DevHost e2e).
- Implementation note (G): the template's `level.openworld` is top-down with the `yard` Level's
  capsule Player and also sets `seaLevel: 0` (ponds).

## Tools

- Implementation note (G): `deno task dev --level X` accepts a sandbox Level name or a `level.*`
  Asset ID; anything else is the new error **TAE9709** (toolchain catalog and `docs/errors.md`).
  `--level` without `--clients` is accepted and does nothing.
- Implementation note (G): `probe:streaming` lives in `apps/sandbox/perf/streaming_probe.ts` next
  to `fps_probe.ts` (it reuses the DevHost harness of `apps/sandbox/e2e/`), with the pure pass rule
  in `streaming_criteria.ts` (+ test). It also fails on `overBudgetFrames > 0` and on a run that
  generated no Chunk. Output: `apps/sandbox/perf/out/streaming-<date>.json`.
- Implementation note (G): the template smoke's Open World check
  (`tools/template/template_smoke_open_world.ts`) waits for `__toyart.openWorld.active`, then
  `whenSettled`, and requires `stats().chunks.simulate + render ≥ 9`, `recenters == 0` and no
  `failed`/`refused` Chunk.

## e2e

- Implementation note (G): shared helpers in `apps/sandbox/e2e/open_world_page.ts` read
  `__toyart.openWorld` structurally (no engine import); the three files and the probe rely on
  stream D exposing `__toyart.openWorld` with `withhold`, the loading hint
  `[data-toyart-loading-hint]`, and `window.game.room.saveNow()` (M10).
- Implementation note (G): flying at 50 m/s writes the Player Character's transform every
  animation frame at y 40 m (`startFlying`); there is no fly mode.
- Implementation note (G): server Ticks are not visible to a page, so "within 2 Ticks" is measured
  in wall-clock time on one machine: B's `onChunk` sees the op at most 2 × 50 ms + 50 ms slack
  after A's action result arrived (the server sends both in the same Tick).
- Implementation note (G): a page cannot send a Chunk request beyond its rings, so the request
  limit is checked with a headless msgpack client (`open_world_socket.ts`, a guest in the same Open
  World): a `low` want at distance lowDetail + slack + 1 is `ChunkRefused{outOfRange, TAE8962}`, at
  lowDetail + slack it gets a `ChunkSummary`.
- Implementation note (G): the resync check decodes B's received frames after the DevHost restart
  and asserts the first `ChunkEdits` of the home Chunk has `reset: false`, `fromSeq` = the seq B
  knew and only newer ops (usually none); a new edit from A then reaches B live.
- Implementation note (G): the large-coordinate jitter rule passes when two idle captures 0.5 s
  apart pass the QA-04 thresholds, or their mean ΔE is at most 1.5 × the origin's + 1e-4 (wind
  sway keeps moving).
- Implementation note (G): the three files are `SELF_SERVED_E2E` (no preview build) and run in the
  CI shards `large-coords`, `streaming` and `world-edits` with .NET; `e2e_shards_test.ts` checks
  it.

## Docs

- Implementation note (G): water and LOD art direction are `docs/art-style/principles.md` §10.1 and
  §10.2. `docs/features.md` has no notes column (status lives on the roadmap pages), so only the
  PROC-27 description's inline M12/M13 deferral was updated. `docs/README.md` now also indexes the
  M12 and M13 contracts.
