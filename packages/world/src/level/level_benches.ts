/**
 * Shared inputs of the world benches (report only, `deno task bench`, M04 §17.5): a 200-Entity
 * Level with 40 Prefab instances over the fixture Prefabs, and its edited twin. Not shipped API.
 *
 * @module
 */

/** A 200-Entity Level: 160 plain entries plus 40 `prefab.toy-crate` instances (2 Entities each, so 240 spawned). */
export function benchLevel(color = "cream"): Record<string, unknown> {
  const entities: Record<string, unknown>[] = [];
  for (let i = 0; i < 160; i++) {
    entities.push({
      id: `block-${i}`,
      transform: { position: { x: i % 20, y: 0, z: Math.floor(i / 20) } },
      mesh: { shape: "box", color: i === 0 ? color : "cream" },
    });
  }
  for (let i = 0; i < 40; i++) {
    entities.push({
      id: `crate-${i}`,
      $prefab: "prefab.toy-crate",
      transform: { position: { x: i, y: 0, z: -3 } },
      ...(i % 4 === 0 ? { $overrides: { lid: { mesh: { color: "ink" } } } } : {}),
    });
  }
  return {
    type: "level",
    formatVersion: 2,
    id: "level.bench",
    name: "bench",
    componentVersions: { mesh: 1, transform: 1 },
    entities,
  };
}
