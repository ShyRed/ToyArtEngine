/**
 * The marker of `@toyart/engine/testing` (M24 §2.3): every Test World handle carries it as its
 * `Symbol.toStringTag`, so a minified chunk that contains `createTestWorld` (and so also
 * `createTestRoom`, which builds on it) contains this string, and `check:bundle` fails a
 * production build that does (`FORBIDDEN_STRINGS` in `apps/sandbox/check_production_bundle.ts`).
 *
 * Tests only.
 *
 * @module
 */

/** A string only the engine's test kit contains. */
export const ENGINE_TESTING_MARKER = "toyart-engine-testing";
