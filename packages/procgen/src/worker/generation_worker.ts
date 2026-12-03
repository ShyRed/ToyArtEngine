/**
 * The worker side of the Generation Pool (M11 contract §7): `serveGenerationWorker` registers the
 * shipped Generators plus a Game's own, answers `{ id, job }` messages with `{ id, result }` or
 * `{ id, error }` (both with `ms`, the job's worker time, M13 §8.6), and transfers every
 * typed-array buffer of a result.
 *
 * @module
 */

import { isToyArtError } from "@toyart/core";
import type { Generator } from "../generator.ts";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { SHIPPED_GENERATORS } from "../shipped_generators.ts";
import type { GenerationJob, GenerationResult } from "./generation_job.ts";
import { runGenerationJob } from "./inline_runner.ts";
import { collectTransferables } from "./transferables.ts";

/** A message to a worker. */
export interface GenerationRequest {
  readonly id: number;
  readonly job: GenerationJob;
}

/** A failure as it crosses the thread boundary. */
export interface GenerationWorkerError {
  /** The TAE code of the cause, or "" for a plain Error. */
  readonly code: string;
  readonly message: string;
  readonly details: unknown;
}

/** A message from a worker. */
export type GenerationResponse =
  | { readonly id: number; readonly result: GenerationResult; readonly ms?: number }
  | { readonly id: number; readonly error: GenerationWorkerError; readonly ms?: number };

/** The `self` of a module worker, as far as this file uses it. */
interface WorkerScope {
  onmessage: ((event: MessageEvent<GenerationRequest>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
}

/** An error as plain data. */
export function workerErrorOf(error: unknown): GenerationWorkerError {
  if (isToyArtError(error)) {
    return { code: error.code, message: error.message, details: error.details ?? null };
  }
  return {
    code: "",
    message: error instanceof Error ? error.message : String(error),
    details: null,
  };
}

/**
 * Call once at the top level of a module worker. Registers the shipped Generators plus
 * `generators`, answers jobs, and transfers every typed-array buffer of a result.
 */
export function serveGenerationWorker(
  options?: { readonly generators?: readonly Generator[] },
): void {
  const registry = createGeneratorRegistry([...SHIPPED_GENERATORS, ...(options?.generators ?? [])]);
  const scope = globalThis as unknown as WorkerScope;
  scope.onmessage = (event) => {
    const { id, job } = event.data;
    let response: GenerationResponse;
    let transfer: ArrayBuffer[] = [];
    // Worker time of the job (M13 §8.6, `jobMs`): infrastructure timing, never Generator input.
    const start = performance.now();
    try {
      const result = runGenerationJob(job, registry);
      response = { id, result, ms: performance.now() - start };
      transfer = collectTransferables(result);
    } catch (error) {
      response = { id, error: workerErrorOf(error), ms: performance.now() - start };
    }
    scope.postMessage(response, transfer);
  };
}
