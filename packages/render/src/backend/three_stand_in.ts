/**
 * Test helper (not exported by `mod.ts`): a stand-in for the three.js module, so backend tests run
 * in Deno without a GPU.
 *
 * Every property read gives another stand-in, calls and `new` return stand-ins, writes are kept
 * (so a test can install its own constructor, e.g. `three.PointLight = ...`), and numeric use
 * reads as 0. A stand-in is not a thenable, so `await` on one resolves at once.
 *
 * @module
 */

import type { ThreeModule } from "./three_types.ts";

/** A stand-in for any three.js value (see the module doc). */
export function standIn(): Record<PropertyKey, unknown> {
  const written = new Map<PropertyKey, unknown>();
  return new Proxy(function standInFunction() {}, {
    get(_target, key) {
      if (key === "then") return undefined;
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === Symbol.iterator) return function* () {};
      if (!written.has(key)) written.set(key, standIn());
      return written.get(key);
    },
    set(_target, key, value) {
      written.set(key, value);
      return true;
    },
    apply: () => standIn(),
    construct: () => standIn(),
  }) as unknown as Record<PropertyKey, unknown>;
}

/** A stand-in three.js module whose members can be replaced through the returned record. */
export function standInThree(): {
  readonly three: ThreeModule;
  readonly members: Record<PropertyKey, unknown>;
} {
  const members = standIn();
  return { three: members as unknown as ThreeModule, members };
}
