/**
 * A 200-Entity document shaped like a Level (entity entries with transforms, names, Prefab
 * instances and overrides) for the document benches. Bench-only module.
 *
 * @module
 */

import type { DocumentEnvelope } from "./envelope.ts";

/** A Level-like document with `count` entity entries (every fifth one a Prefab instance). */
export function benchLevelDocument(count = 200): DocumentEnvelope & { entities: unknown[] } {
  const entities = Array.from({ length: count }, (_, i) =>
    i % 5 === 0
      ? {
        id: `crate-${i}`,
        $prefab: "prefab.toy-crate",
        transform: { position: { x: i * 0.75, y: 0, z: -i * 0.5 } },
        $overrides: { lid: { mesh: { color: "felt-red" } } },
      }
      : {
        id: `block-${i}`,
        transform: {
          position: { x: 1e7 + i * 0.1, y: 0.5, z: -3.25 * i },
          rotation: { x: 0, y: Math.sin(i), z: 0, w: Math.cos(i) },
        },
        name: { value: `Block ${i}` },
        mesh: { shape: { type: "box", size: { x: 1, y: 1, z: 1 } }, color: "cream" },
        rigidBody: { type: "fixed" },
      });
  return {
    type: "level",
    formatVersion: 2,
    id: "level.bench",
    componentVersions: { mesh: 1, name: 1, rigidBody: 1, transform: 1 },
    entities,
  } as DocumentEnvelope & { entities: unknown[] };
}
