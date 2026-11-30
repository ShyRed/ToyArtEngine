/**
 * Content changes reaching the running Level (AST-09, M04 §6.9, §10.9, §14.5): a registry change of
 * an Asset that arrived through the content channel (`glue/content_channel.ts`, which notes it here
 * with its arrival time) asks the `level` Resource to re-resolve the current Level when the changed
 * Asset is the Level or one of its dependencies; the diff is applied by Stable ID at the next Tick
 * boundary and `lastHotReload()` reports the real latency. Registry changes made by code
 * (`setManifest`, `registerEntry`) leave the Level to that code. Every change of an Animation Graph
 * (or of the mesh one depends on) resets the animators that play it.
 *
 * Internal module.
 *
 * @module
 */

import { resetAnimator } from "@toyart/animation";
import type { AssetChange, AssetRegistry } from "@toyart/assets";
import { type EntityId, getLogger, type Unsubscribe, type World } from "@toyart/core";

const engineLog = getLogger("engine");

/** The internal seam of the `level` Resource (world's LevelControlState, M04 §18.2). */
interface LevelContentSeam {
  applyContentChange(
    change: { readonly assetId: string; readonly file?: string; readonly receivedAt?: number },
  ): Promise<boolean>;
}

/** One Game's content-change wiring. */
export interface LevelWiring {
  /** A content-channel change of `id` arrived at `receivedAt` (Date.now()): its registry change reaches the Level. */
  noteReceived(id: string, receivedAt: number): void;
  /**
   * While `skip(id)` answers true, a content change of Asset `id` does not reach the Level (it still
   * reaches the registry). The editor skips the Level it edits (M08 §12.2): its Edit State is the
   * source, and its own saves would otherwise come back as a hot reload. null removes the filter.
   */
  skipLevelChanges(skip: ((id: string) => boolean) | null): void;
  /** Stop listening. */
  dispose(): void;
}

const wiringByWorld = new WeakMap<World, LevelWiring>();

/** The wiring the engine Plugin installed on `world`, or undefined (the content channel feeds it). */
export function levelWiringOf(world: World): LevelWiring | undefined {
  return wiringByWorld.get(world);
}

/** Subscribe to `world`'s Asset registry. Games without the `assets` Resource get a no-op. */
export function installLevelWiring(world: World): LevelWiring {
  const received = new Map<string, number>();
  let skip: ((id: string) => boolean) | null = null;
  if (!hasResource(world, "assets")) {
    return { noteReceived: () => {}, skipLevelChanges: () => {}, dispose: () => {} };
  }
  const assets = world.resource("assets");
  const unsubscribe: Unsubscribe = assets.onChange((change) => {
    resetAnimatorsOf(world, assets, change);
    const receivedAt = received.get(change.id);
    if (receivedAt === undefined) return;
    received.delete(change.id);
    if (skip?.(change.id) === true) {
      engineLog.info(`${change.id} changed on disk; the editor's Edit State of it is kept.`);
      return;
    }
    applyToLevel(world, assets, change, receivedAt);
  });
  const wiring: LevelWiring = {
    noteReceived: (id, receivedAt) => received.set(id, receivedAt),
    skipLevelChanges(next) {
      skip = next;
    },
    dispose: () => {
      unsubscribe();
      wiringByWorld.delete(world);
    },
  };
  wiringByWorld.set(world, wiring);
  return wiring;
}

/** Hand the change to the `level` Resource's hot reload (it ignores unrelated Assets). */
function applyToLevel(
  world: World,
  assets: AssetRegistry,
  change: AssetChange,
  receivedAt: number,
): void {
  if (!hasResource(world, "level")) return;
  const level = world.resource("level") as unknown as Partial<LevelContentSeam>;
  if (typeof level.applyContentChange !== "function") return;
  level.applyContentChange({
    assetId: change.id,
    file: assets.entry(change.id)?.file,
    receivedAt,
  }).catch((error: unknown) => {
    engineLog.error(`hot reload of ${change.id} failed: ${String(error)}`);
  });
}

/** Reset every animator whose graph is the changed Asset or depends on it (its mesh). */
function resetAnimatorsOf(world: World, assets: AssetRegistry, change: AssetChange): void {
  if (world.registry.component("animator") === undefined || world.phase !== null) return;
  const affected: EntityId[] = [];
  for (const entity of world.query({ with: ["animator"] }).entities) {
    const graph = entity.animator.graph;
    if (graph === "") continue;
    if (graph === change.id || assets.dependencies(graph).includes(change.id)) {
      affected.push(entity.id);
    }
  }
  for (const entity of affected) resetAnimator(world, entity);
}

/** True when the World has a Resource of that name. */
function hasResource(world: World, name: string): boolean {
  return world.registry.resources().some((resource) => resource.name === name);
}
