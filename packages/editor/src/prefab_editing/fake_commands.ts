/**
 * Test support: minimal Editor Command factories and Prefab functions that act on a headless
 * World, so the Prefab flows can be tested without the other streams' modules. Instances are
 * spawned as one Entity with `prefabInstance` (no Prefab expansion).
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import {
  dumpWorld,
  type EntityDocument,
  loadWorldDump,
  type PrefabDocument,
  spawnEntityDocuments,
} from "@toyart/world";
import type { CommandFactories, PrefabTools } from "../save/content_tools.ts";
import type { EditorCommandLike } from "../save/seams.ts";
import { liveEntity } from "./create_prefab.ts";

/** Despawns the live Entity with `uid` (no-op when missing). */
function despawnUid(world: World, uid: string): void {
  const entity = liveEntity(world, uid);
  if (entity !== undefined) world.despawn(entity);
  world.flush();
}

/** Fake factories: spawn, despawn, reparent, composite; set* record their arguments. */
export function fakeCommandFactories(): CommandFactories & { readonly fieldSets: unknown[][] } {
  const fieldSets: unknown[][] = [];
  const noop = (label: string): EditorCommandLike => ({ label, do() {}, undo() {} });
  return {
    fieldSets,
    setFieldCommand(uid, component, path, value) {
      fieldSets.push([uid, component, path, value]);
      return noop("Set field");
    },
    setComponentCommand: () => noop("Set component"),
    setLevelSettingsCommand: () => noop("Level settings"),
    spawnEntitiesCommand(entries, label = "Spawn") {
      return {
        label,
        do(world) {
          for (const entry of entries) {
            const record = entry as Record<string, unknown>;
            if (typeof record.$prefab === "string") {
              const { id, $prefab, ...data } = record;
              spawnEntityDocuments(world, [{ id, ...data } as EntityDocument], {
                purpose: "authored",
                componentVersions: { transform: 1 },
              });
              world.flush();
              world.add(liveEntity(world, String(id))!, "prefabInstance", {
                prefab: String($prefab),
                path: "",
                unresolved: false,
              });
            } else {
              spawnEntityDocuments(world, [entry], {
                purpose: "authored",
                componentVersions: { transform: 1, name: 1 },
              });
            }
          }
          world.flush();
        },
        undo(world) {
          for (const entry of entries) despawnUid(world, entry.id);
        },
      };
    },
    despawnEntitiesCommand(uids) {
      let dump: ReturnType<typeof dumpWorld> | null = null;
      return {
        label: "Delete",
        do(world) {
          const ids = uids.map((uid) => world.resource("stableIds").get(uid)!).filter((id) =>
            id !== undefined
          );
          dump = dumpWorld(world, { select: ids });
          for (const uid of uids) despawnUid(world, uid);
        },
        undo(world) {
          if (dump !== null) loadWorldDump(world, dump);
          world.flush();
        },
      };
    },
    reparentCommand(uid, parentUid) {
      return {
        label: "Reparent",
        do(world) {
          const parent = parentUid === null ? null : liveEntity(world, parentUid)!.id;
          world.add(liveEntity(world, uid)!, "parent", { entity: parent as EntityId | null });
          world.flush();
        },
        undo(world) {
          world.remove(liveEntity(world, uid)!, "parent");
          world.flush();
        },
      };
    },
    compositeCommand(label, commands) {
      return {
        label,
        do(world) {
          for (const command of commands) command.do(world);
        },
        undo(world) {
          for (const command of [...commands].reverse()) command.undo(world);
        },
      };
    },
  };
}

/** Fake Prefab functions: the document lists the root and its direct children by Stable ID. */
export function fakePrefabTools(overrides: EntityDocument = { id: "x" }): PrefabTools {
  return {
    allocateStableId(world, base, reserved) {
      for (let n = 1;; n++) {
        const id = `${base}-${n}`;
        if (world.resource("stableIds").get(id) === undefined && !reserved?.has(id)) return id;
      }
    },
    prefabDocumentFromWorld(world, rootUid, options) {
      const root = liveEntity(world, rootUid)!;
      const children = world.entities.filter((entity) => entity.parent?.entity === root.id);
      return {
        type: "prefab",
        formatVersion: 1,
        id: options.base?.id ?? `prefab.${options.name}`,
        componentVersions: {},
        entities: [
          { id: "root" },
          ...children.map((child) => ({ id: child.uid!.value, parent: { entity: "root" } })),
        ] as unknown as EntityDocument[],
      };
    },
    instanceOverrides: () => overrides,
    applyOverridesToPrefab(prefab: PrefabDocument, patch: EntityDocument): PrefabDocument {
      const { id: _id, ...data } = patch as Record<string, unknown>;
      const [root, ...rest] = prefab.entities;
      return { ...prefab, entities: [{ ...root, ...data } as EntityDocument, ...rest] };
    },
  };
}
