/**
 * A hostile Prefab cannot exhaust resolution time (D16): a linear parent chain as long as the
 * document limits allow (an array holds at most `maxKeysPerObject` items, 10 000) passes the
 * load-time tree check and resolves in linear time.
 * Before the fix both parent-chain checks were quadratic or cubic (n = 4000 took 32 s).
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { DEFAULT_DOCUMENT_LIMITS, loadDocument } from "@toyart/assets";
import { createGame } from "@toyart/engine";
import { worldErrors } from "../world_errors.ts";
import type { PrefabDocument } from "./prefab_document.ts";
import { prefabFormat } from "./prefab_format.ts";
import { resolvePrefab } from "./resolve_prefab.ts";

/** Generous for slow CI runners; the linear check takes well under 100 ms here. */
const BUDGET_MS = 3000;

/** A Prefab whose entries form one parent chain: root <- e1 <- e2 <- ... */
function chainPrefab(length: number): PrefabDocument {
  const entities: Record<string, unknown>[] = [{ id: "root", transform: {} }];
  for (let i = 1; i < length; i++) {
    entities.push({
      id: `e${i}`,
      transform: {},
      parent: { entity: i === 1 ? "root" : `e${i - 1}` },
    });
  }
  return {
    type: "prefab",
    formatVersion: 1,
    id: "prefab.chain",
    componentVersions: { parent: 1, transform: 1 },
    entities,
  } as unknown as PrefabDocument;
}

Deno.test("the longest allowed parent chain loads and resolves within the time budget", () => {
  const length = Math.min(
    DEFAULT_DOCUMENT_LIMITS.maxEntitiesPerDocument,
    DEFAULT_DOCUMENT_LIMITS.maxKeysPerObject,
  );
  const registry = createGame({ headless: true }).world.registry;
  const document = chainPrefab(length);
  const loadStart = performance.now();
  const loaded = loadDocument(prefabFormat, document, { registry });
  const loadMs = performance.now() - loadStart;
  const resolveStart = performance.now();
  const resolved = resolvePrefab("prefab.chain", {
    registry,
    source: {
      document: (id) =>
        id === "prefab.chain" ? loaded : worldErrors.unknownPrefab({ prefab: id, candidates: [] }),
    },
  });
  const resolveMs = performance.now() - resolveStart;
  assertEquals(resolved.entries.length, length);
  assert(loadMs < BUDGET_MS, `load took ${loadMs.toFixed(0)} ms`);
  assert(resolveMs < BUDGET_MS, `resolve took ${resolveMs.toFixed(0)} ms`);
});

Deno.test("a parent cycle in a long chain is still TAE7406", () => {
  const registry = createGame({ headless: true }).world.registry;
  const document = chainPrefab(2000) as unknown as { entities: Record<string, unknown>[] };
  // e1 now points at the last entry: e1..e1999 form a cycle that never reaches the root.
  document.entities[1].parent = { entity: "e1999" };
  const error = assertThrows(() =>
    loadDocument(prefabFormat, document as unknown as PrefabDocument, { registry })
  ) as Error & { problems?: readonly { message: string }[] };
  assert(error.problems?.some((p) => p.message.startsWith("TAE7406")), error.message);
});
