/**
 * The marker of `@toyart/engine/testing` (M24 §2.3): every Test World (from `createTestWorld` and
 * `createTestRoom`) carries it as its `Symbol.toStringTag`, so a minified chunk that contains the
 * Test World contains this string, and `check:bundle` fails a production build that does
 * (`FORBIDDEN_STRINGS` in `apps/sandbox/check_production_bundle.ts`). The net marker alone does
 * not cover this entry: `createTestWorld` never reaches the net fakes.
 *
 * Tests only.
 *
 * @module
 */

/** A string only the Game test kit's Test World contains. */
export const ENGINE_TESTING_MARKER = "toyart-engine-testing";
