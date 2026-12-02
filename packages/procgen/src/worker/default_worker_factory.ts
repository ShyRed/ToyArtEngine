/**
 * Creates the default Generation Pool worker (M11 contract §7). The `new URL(..., import.meta.url)`
 * form is what Vite bundles into a worker chunk in every app and Game build.
 *
 * @module
 */

/** A module worker running the shipped Generators (`default_worker.ts`). */
export function createDefaultGenerationWorker(): Worker {
  return new Worker(new URL("./default_worker.ts", import.meta.url), { type: "module" });
}
