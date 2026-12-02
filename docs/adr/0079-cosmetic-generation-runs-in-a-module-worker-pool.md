# 0079. Cosmetic generation runs in a module worker pool with an inline fallback

- Status: Accepted
- Date: 2026-12-02

## Context

PROC-04 and PERF-07 put generation off the main thread: a pool of at most four Web Workers with
transferable buffers and cancellation when a Chunk unloads. The engine has no worker yet. Apps and
Games build with Vite; tests run in Deno; headless Games and tools have no reason to start threads.
Games may register their own Generators.

## Decision

- `createGenerationPool` runs `min(4, hardwareConcurrency − 1)` (at least 1) module workers,
  started lazily on the first job. Jobs are plain data (a Recipe and its closure, a Generator call,
  or a merge); results transfer every typed-array buffer.
- The default worker entry is a procgen module created with `new Worker(new URL(..., import.meta.url),
  { type: "module" })`, which Vite bundles as a worker chunk and Deno runs as is.
- Size 0 runs jobs inline (headless default and many tests). A job that needs a Generator the
  worker does not have runs inline with a one-time warning; a Game passes `generationWorker` with
  its own entry that calls `serveGenerationWorker({ generators })`.
- Cancellation is by `AbortSignal` or group (an Entity, later a Chunk); a running job's result is
  dropped, the worker is not terminated.
- Inline and worker output must be byte-identical (hash test).

## Consequences

Positive:

- One code path for browser, Deno tests, generated Games and tools; determinism is checked across
  threads.

Negative:

- Game Generators need a worker entry file to run off the main thread.
- Jobs send their Recipe closure each time (small JSON) instead of sharing a library.

## Alternatives considered

- **A shared worker or a worker per job.** Startup cost per job, or lifetime issues across tabs.
- **Terminating workers on cancel.** Restart cost; most jobs finish in milliseconds.
- **Classic (non-module) workers.** No ES module imports in workers built by Vite and Deno.
