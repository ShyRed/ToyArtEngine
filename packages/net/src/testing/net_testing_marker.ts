/**
 * The marker of `@toyart/net/testing` (M24 §2.3): the fake servers and the fake clock carry it as
 * their `Symbol.toStringTag`, so a minified chunk that contains them contains this string, and
 * `check:bundle` fails a production build that does (`FORBIDDEN_STRINGS` in
 * `apps/sandbox/check_production_bundle.ts`).
 *
 * Tests only.
 *
 * @module
 */

/** A string only the net test fakes contain. */
export const NET_TESTING_MARKER = "toyart-net-testing";

/** Tags `target` with {@link NET_TESTING_MARKER} (its `Symbol.toStringTag`) and returns it. */
export function markNetTesting<T extends object>(target: T): T {
  Object.defineProperty(target, Symbol.toStringTag, { value: NET_TESTING_MARKER });
  return target;
}
