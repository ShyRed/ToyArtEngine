# 0129. `ultra` is an opt-in Quality; SMAA replaces FXAA above `low`, and no temporal anti-aliasing ships

- Status: Accepted
- Date: 2026-12-08

## Context

REN-40 (Must) adds a fourth Quality Preset above `high` for strong GPUs (denser grass, PCSS,
full-resolution shafts, larger bakes, finer AO). M18's Capability Report and Adaptive Quality pick
and step between three levels. REN-35 (Should) replaces FXAA where MSAA is unavailable; FXAA blurs
the toy materials' fine detail and the hull outlines. Temporal anti-aliasing (TRAA, TAAU) ships
with three.js 0.187.

## Decision

- **`ultra` is last and opt-in.** `QUALITY_LEVELS` becomes low, medium, high, ultra. The start pick
  and Adaptive Quality's single step up use `AUTO_QUALITY_LEVELS` (low to high) and never choose
  `ultra`; Players opt in through settings, `?quality=ultra` or `setQuality`. Adaptive Quality steps
  down from `ultra` like from any level. `ultra` has no frame budget; its frame time is recorded.
- **Settings stay v4.** The `graphics.quality` enum only widens; nothing migrates.
- **Anti-aliasing.** `low` keeps FXAA (two full-screen passes at most on mobile). `medium` uses
  MSAA 4× on WebGPU and SMAA on WebGL2; `high` and `ultra` use MSAA 4×, and SMAA wherever the scene
  pass cannot multisample.
- **No temporal anti-aliasing** in v1: it ghosts on hull outlines and reprojects skinned, morphed
  and transparent content wrongly. Frozen-time captures (QA-21) also stay simpler without history
  buffers.

## Consequences

Positive:

- Strong GPUs get a visibly richer image without raising the budgets of `high` and `low`.
- Every hard-coded list of levels is replaced by imports of the one type (a scan test guards it).

Negative:

- An older engine reading a settings document with `"ultra"` falls back to its defaults.
- SMAA adds two full-screen passes where it runs; it is kept off `low`.

## Alternatives considered

- **Auto-picking `ultra` from a GPU benchmark.** A startup benchmark was deferred in M18; strong
  GPUs vary too much to guess safely.
- **TRAA for `ultra`.** Ghosting on outlines contradicts the toy look.
