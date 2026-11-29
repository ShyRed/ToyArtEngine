/**
 * `@toyart/core/testing`: helpers for engine and Game tests. Not part of the runtime API and never
 * imported by runtime code.
 *
 * - {@linkcode assertNoAllocation}: the PERF-05 allocation gate (§14.3) for `deno task test:alloc`.
 * - {@linkcode sampleData}: seeded valid data for any Fields schema (M04 §5.4 round-trip tests).
 *
 * @module
 */

export {
  type AllocationGateOptions,
  type AllocationGateResult,
  assertNoAllocation,
  canMeasureAllocation,
} from "./src/testing/allocation_gate.ts";
export { sampleData, type SampleDataOptions } from "./src/testing/sample_data.ts";
