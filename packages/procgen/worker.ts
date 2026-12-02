/**
 * `@toyart/procgen/worker`: the worker side of the Generation Pool (M11 contract §7). A Game with
 * its own Generators writes a module worker that calls `serveGenerationWorker({ generators })`
 * and passes `createGame({ generationWorker: () => new Worker(new URL("./generation_worker.ts",
 * import.meta.url), { type: "module" }) })`.
 *
 * @module
 */

export { serveGenerationWorker } from "./src/worker/generation_worker.ts";
export type {
  GenerationRequest,
  GenerationResponse,
  GenerationWorkerError,
} from "./src/worker/generation_worker.ts";
