/**
 * Spawn a Prefab by name (WLD-03, M04 §7.3, exit criterion 3).
 *
 * @module
 */

import {
  didYouMean,
  type EntityId,
  type Quat,
  type SpawnData,
  type Vec3,
  type World,
} from "@toyart/core";
import { type SpawnInput, spawnInputs } from "../entities/spawn_entries.ts";
import { worldErrors } from "../world_errors.ts";
import { joinPath, mapRenamedPaths } from "./resolve_prefab.ts";

/** Options of {@link spawnPrefab}. */
export interface SpawnPrefabOptions {
  /** Stable ID of the instance root (children get "<id>/<path>"); default: none. */
  readonly id?: string;
  /** Root World Position; merged over the Prefab's root transform. */
  readonly at?: Partial<Vec3>;
  readonly rotation?: Quat;
  /** Root patch in runtime form (EntityIds allowed). */
  readonly patch?: SpawnData;
  /** Child path -> runtime-form patch. */
  readonly overrides?: Readonly<Record<string, SpawnData>>;
  /** Default true: entries with `persistence.editorOnly` are not spawned (false: the editor). */
  readonly skipEditorOnly?: boolean;
}

/**
 * Spawn a loaded Prefab by Asset ID. Works inside phases (deferred, like world.spawn) and outside.
 * TAE7401 unknown Prefab (did-you-mean over manifest prefab IDs), TAE7402 known but not loaded
 * ("preload it": `await game.assets.preload(["prefab.gear"])`; Level dependencies are preloaded).
 * Returns the root EntityId.
 *
 * Every spawned Entity gets `prefabInstance { prefab, path }`; with `id` the root's `uid` is `id`
 * and each child's `<id>/<path>`. TAE7407 for an `overrides` path the Prefab does not have.
 */
export function spawnPrefab(
  world: World,
  prefab: string,
  options: SpawnPrefabOptions = {},
): EntityId {
  const resolved = world.resource("prefabs").resolve(prefab);
  const childPaths = resolved.entries.map((entry) => entry.path).filter((path) => path !== "");
  const overrides = new Map<string, SpawnData>();
  for (const [key, patch] of Object.entries(options.overrides ?? {})) {
    const path = mapRenamedPaths(resolved, key);
    if (!childPaths.includes(path)) {
      throw worldErrors.overrideTargetUnknown({
        path: key,
        prefab,
        candidates: didYouMean(key, childPaths),
      });
    }
    overrides.set(path, patch);
  }
  const inputs = resolved.entries.map((entry, index): SpawnInput => {
    const patch = entry.path === "" ? rootPatch(options) : overrides.get(entry.path);
    return {
      key: entry.path === "" ? "root" : entry.path,
      ...(options.id === undefined ? {} : { uid: joinPath(options.id, entry.path) }),
      components: entry.data,
      runtime: { prefabInstance: { prefab, path: entry.path } },
      path: `${prefab}#${entry.path === "" ? "root" : entry.path}[${index}]`,
      ...(patch === undefined ? {} : { patch }),
    };
  });
  const ids = spawnInputs(world, inputs, {
    purpose: "authored",
    externalRefs: "error",
    skipEditorOnly: options.skipEditorOnly ?? true,
    rejectRuntimeComponents: false,
    site: `spawnPrefab("${prefab}")`,
  });
  const root = ids[0];
  if (root === undefined) {
    throw worldErrors.prefabRootInvalid({ prefab });
  }
  return root;
}

/** `patch`, then `at` and `rotation` over the root transform. */
function rootPatch(options: SpawnPrefabOptions): SpawnData | undefined {
  if (options.at === undefined && options.rotation === undefined) return options.patch;
  const base = (options.patch ?? {}) as Record<string, unknown>;
  const transform = { ...(base.transform as Record<string, unknown> | undefined) };
  if (options.at !== undefined) {
    transform.position = { ...(transform.position as object | undefined), ...options.at };
  }
  if (options.rotation !== undefined) transform.rotation = options.rotation;
  return { ...base, transform } as SpawnData;
}
