/**
 * Test support: a headless World (core Components only, plus any test Plugins) loaded from a small
 * Level document, the way the Edit State is loaded, without a Game or a renderer.
 *
 * @module
 */

import { createSimulation, type Plugin, type World } from "@toyart/core";
import { type EntityDocument, type LevelDocument, spawnEntityDocuments } from "@toyart/world";

/** A Level document with complete componentVersions for `entities`. */
export function testLevel(
  world: World,
  entities: readonly EntityDocument[],
  extra: Partial<LevelDocument> = {},
): LevelDocument {
  const versions: Record<string, number> = {};
  for (const entry of entities) {
    for (const key of Object.keys(entry)) {
      const component = world.registry.component(key);
      if (component !== undefined) versions[key] = component.version;
    }
  }
  return {
    type: "level",
    formatVersion: 4,
    id: "level.test-yard",
    name: "testYard",
    componentVersions: versions,
    entities,
    ...extra,
  } as LevelDocument;
}

/** A World with core Components and `plugins`. */
export function testWorld(plugins: readonly Plugin[] = []): World {
  return createSimulation({ plugins: [...plugins] }).world;
}

/** Spawns the entries of `document` into `world` (authored purpose, like a Level load). */
export function loadTestLevel(world: World, document: LevelDocument): void {
  spawnEntityDocuments(world, document.entities, {
    purpose: "authored",
    componentVersions: document.componentVersions,
  });
  world.flush();
}

/** The live Entity with a Stable ID (throws when missing). */
export function entityOf(world: World, uid: string) {
  const id = world.resource("stableIds").get(uid);
  const entity = id === undefined ? undefined : world.get(id);
  if (entity === undefined) throw new Error(`no Entity with Stable ID "${uid}"`);
  return entity;
}
