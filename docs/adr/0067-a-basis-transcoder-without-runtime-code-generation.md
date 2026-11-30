# 0067. KTX2 uses a Basis transcoder built without runtime code generation

- Status: Accepted
- Date: 2026-11-30

## Context

The Game server's default Content-Security-Policy allows `script-src 'self' 'wasm-unsafe-eval'`:
WebAssembly may compile, JavaScript may not be generated at run time. three.js decodes KTX2 textures
with the Basis Universal transcoder, an Emscripten build whose embind glue creates its call wrappers
with `new Function`. Under the default policy every KTX2 texture served by a Game server failed to
load (since M06; found by M08's DevHost e2e test, and the sandbox's `deno task dev` stalled loading
`level.assets-demo`). Adding `'unsafe-eval'` would let any injected string run as code on every
page of every Game, including pages that hold an Account's session.

## Decision

- **No `'unsafe-eval'`.** The default policy stays as it is.
- **render vendors its own transcoder build** in `packages/render/vendor/basis/`: Basis Universal
  `v1_60` compiled with Emscripten 6.0.12, upstream's options plus `-sDYNAMIC_EXECUTION=0` (embind
  uses closures instead of generated code), `-sENVIRONMENT=web,worker`,
  `-sINCOMING_MODULE_JS_API=wasmBinary,onRuntimeInitialized` and
  `-sEXPORTED_RUNTIME_METHODS=HEAP8`. `deno task basis:build` reproduces it from a Basis checkout
  and an emsdk; the output is committed, so CI and Games never need Emscripten.
- `KTX2Loader` gets a `LoadingManager` whose URL modifier sends its two transcoder requests to
  these files; three's own files stay untouched. A test fails when the vendored glue contains
  `eval` or the `Function` constructor, and the DevHost e2e test runs under the default policy.

## Consequences

Positive:

- KTX2 works in every Game under the strict default policy.
- The engine controls the transcoder version independently of three.js releases.

Negative:

- About 650 kB of vendored binary and glue in the repo and the Client package; three's unused copy
  is still emitted by Vite because `KTX2Loader` references it with `new URL`.
- Updating Basis Universal or three's `KTX2Loader` API needs a maintainer with an emsdk; the build
  script pins both versions and checks them.

## Alternatives considered

- **`'unsafe-eval'` in the default policy**: see Context.
- **A per-route policy with `'unsafe-eval'` only for the transcoder worker**: blob workers inherit
  the page's policy, so this cannot be scoped to the worker.
- **A transcoder with plain C exports and our own worker** (no embind at all): more code to own;
  kept as the fallback if a future Emscripten drops the closure path.
