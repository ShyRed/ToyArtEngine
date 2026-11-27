/**
 * `@toyart/core/testing`: helpers for engine and Game tests. Not part of the runtime API and never
 * imported by runtime code.
 *
 * - {@linkcode assertNoAllocation}: the PERF-05 allocation gate (§14.3) for `deno task test:alloc`.
 *
 * @module
 */

export {
  type AllocationGateOptions,
  type AllocationGateResult,
  assertNoAllocation,
  canMeasureAllocation,
} from "./src/testing/allocation_gate.ts";
