# 0081. Generator previews are drawn by a CPU rasterizer

- Status: Accepted
- Date: 2026-12-02

## Context

DEV-24 asks for `deno task procgen:preview <generator-or-preset> --seed 42 --count 9`, a contact
sheet PNG rendered offscreen, and CI writes one per preset. The renderer runs in a browser (WebGPU
or WebGL2); browser screenshots in CI go through Playwright with SwiftShader and are slow and
backend-dependent.

## Decision

- The preview renders with a small CPU rasterizer in `tools/procgen/`: z-buffered triangles, vertex
  colors from the Style Preset palette times the generated shade, a three-band toon ramp on the key
  light, a darker silhouette edge from depth discontinuities, and an orthographic 3/4 view framed
  on the mesh bounds. PNGs are written with the in-repo encoder.
- The output is deterministic, so a sheet can be compared byte for byte when that is useful.
- Previews show shape, proportions and palette use; the in-game look (materials, detail recipes,
  post FX) is checked in the sandbox and by Visual Baselines.

## Consequences

Positive:

- No browser, no GPU and no server in the loop; `--all` runs in seconds in CI on every platform.

Negative:

- A second, simplified drawing of the toy look that can drift from the renderer; it is a preview,
  not a baseline.

## Alternatives considered

- **Playwright and the sandbox page.** Real renderer, but slow, flaky without a GPU, and a dev
  server for a CLI.
- **A headless WebGPU in Deno.** Not available on every CI platform.
