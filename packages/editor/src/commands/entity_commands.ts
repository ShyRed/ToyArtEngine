/**
 * Entity commands (M08 §5): spawn and despawn entity documents, reparent (keeping the world
 * transform) and rename. Despawn captures a dump of the Entities and their children plus every
 * reference other Entities hold to them, so undo restores references too (E5).
 *
 * @module
 */

import {
  type Entity,
  type EntityId,
  type Fields,
  quat,
  type SpawnData,
  vec3,
  type World,
} from "@toyart/core";
import {
  dumpWorld,
  type EntityDocument,
  loadWorldDump,
  spawnEntityDocuments,
  spawnPrefab,
  type WorldDumpDocument,
} from "@toyart/world";
import type { EditorCommand } from "./command.ts";
import { captureData, copy, entityByUid, referencedIds, restoreData } from "./entity_values.ts";
import { requireEntity, setComponentCommand } from "./field_commands.ts";
import {
  appendToOrder,
  touchWorkingDocument,
  workingDocument,
} from "../session/working_document.ts";
import { syncHierarchy } from "@toyart/core";

/** An instance entry (`{ id, $prefab, ...own Components, $overrides? }`) of a Level document. */
function isInstanceEntry(entry: EntityDocument): boolean {
  return typeof (entry as { $prefab?: unknown }).$prefab === "string";
}

/**
 * Spawns one instance entry with `spawnPrefab`: the entry's own Components patch the root and
 * `$overrides` patch the children (`<id>/<path>` Stable IDs). Values are taken as written (Stable
 * ID strings inside them are not resolved; instance entries the editor writes carry transforms).
 */
function spawnInstanceEntry(world: World, entry: EntityDocument): void {
  const { id, $prefab, $overrides, ...own } = entry as unknown as {
    id: string;
    $prefab: string;
    $overrides?: Record<string, SpawnData>;
  } & Record<string, unknown>;
  spawnPrefab(world, $prefab, {
    id,
    patch: own as SpawnData,
    // The Edit State shows editorOnly children, like the Level load (M04 WLD-15).
    skipEditorOnly: false,
    ...($overrides === undefined ? {} : { overrides: $overrides }),
  });
}

/** The live Entities of an instance root `uid` and its children (`<uid>/<path>`). */
function instanceEntities(world: World, uid: string): Entity[] {
  const prefix = `${uid}/`;
  return world.entities.filter((entity) => {
    const value = entity.uid?.value;
    return value === uid || (value !== undefined && value.startsWith(prefix));
  });
}

/**
 * Spawns entity documents (Stable IDs already allocated); undo despawns them. Entries may be Prefab
 * instance entries (`$prefab`), which spawn the Prefab with their Stable ID (the Prefab must be
 * loaded, TAE7402 otherwise).
 */
export function spawnEntitiesCommand(
  entries: readonly EntityDocument[],
  label?: string,
): EditorCommand {
  const documents = entries.map((entry) => copy(entry) as EntityDocument);
  const plain = documents.filter((entry) => !isInstanceEntry(entry));
  const instances = documents.filter(isInstanceEntry);
  const uids = documents.map((entry) => entry.id);
  let appended: string[] = [];
  return {
    label: label ?? (uids.length === 1 ? `Add ${uids[0]}` : `Add ${uids.length} Entities`),
    do(world) {
      for (const uid of uids) {
        if (entityByUid(world, uid) !== undefined) {
          throw new Error(`The Stable ID "${uid}" is already used by a live Entity.`);
        }
      }
      const componentVersions: Record<string, number> = {};
      for (const entry of plain) {
        for (const key of Object.keys(entry)) {
          const component = world.registry.component(key);
          if (component !== undefined) componentVersions[key] = component.version;
        }
      }
      if (plain.length > 0) {
        spawnEntityDocuments(world, plain, {
          purpose: "authored",
          componentVersions,
          externalRefs: "live",
          skipEditorOnly: false,
        });
      }
      try {
        for (const entry of instances) spawnInstanceEntry(world, entry);
      } catch (error) {
        despawnUids(world, uids);
        throw error;
      }
      const order = workingDocument(world).order;
      appended = uids.filter((uid) => !uid.includes("/") && !order.includes(uid));
      appendToOrder(world, appended);
      touchWorkingDocument(world);
    },
    undo(world) {
      despawnUids(world, uids);
      const order = workingDocument(world).order;
      for (const uid of appended) {
        const at = order.indexOf(uid);
        if (at !== -1) order.splice(at, 1);
      }
      touchWorkingDocument(world);
    },
  };
}

/** Despawns the Entities of `uids`, instance children included. */
function despawnUids(world: World, uids: readonly string[]): void {
  for (const uid of uids) {
    for (const entity of instanceEntities(world, uid)) {
      if (world.isAlive(entity)) world.despawn(entity);
    }
  }
}

/** One reference into a despawned set, held by an Entity outside it. */
interface InboundRef {
  readonly holder: string | EntityId;
  readonly component: string;
  readonly data: unknown;
}

/** `roots` and every Entity whose `parent.entity` chain reaches one of them. */
function withDescendants(world: World, roots: readonly Entity[]): Entity[] {
  const set = new Set<EntityId>(roots.map((entity) => entity.id));
  let grew = true;
  while (grew) {
    grew = false;
    for (const entity of world.entities) {
      const parent = entity.parent?.entity;
      if (parent != null && set.has(parent) && !set.has(entity.id)) {
        set.add(entity.id);
        grew = true;
      }
    }
  }
  return world.entities.filter((entity) => set.has(entity.id));
}

/** True when `data` (of a Component with `fields`) holds an EntityId in `ids`. */
function referencesAny(data: unknown, ids: ReadonlySet<EntityId>, fields: Fields): boolean {
  return referencedIds(fields, data).some((id) => ids.has(id));
}

/** Despawns Entities and their children; undo respawns them from a captured dump. */
export function despawnEntitiesCommand(uids: readonly string[]): EditorCommand {
  const wanted = [...uids];
  let dump: WorldDumpDocument | null = null;
  let inbound: InboundRef[] = [];
  return {
    label: wanted.length === 1 ? `Delete ${wanted[0]}` : `Delete ${wanted.length} Entities`,
    do(world) {
      const roots = wanted.map((uid) => requireEntity(world, uid));
      const all = withDescendants(world, roots);
      const ids = new Set(all.map((entity) => entity.id));
      dump = dumpWorld(world, { select: [...ids] });
      inbound = [];
      for (const entity of world.entities) {
        if (ids.has(entity.id)) continue;
        for (const name of Object.keys(entity)) {
          const component = world.registry.component(name);
          const data = (entity as unknown as Record<string, unknown>)[name];
          if (component === undefined || component.name === "uid") continue;
          if (!referencesAny(data, ids, component.fields)) continue;
          inbound.push({
            holder: entity.uid?.value ?? entity.id,
            component: name,
            data: captureData(world, component.fields, data),
          });
        }
      }
      for (const root of roots) if (world.isAlive(root)) world.despawn(root);
      touchWorkingDocument(world);
    },
    undo(world) {
      if (dump === null) return;
      loadWorldDump(world, dump);
      for (const ref of inbound) {
        const holder = typeof ref.holder === "string"
          ? entityByUid(world, ref.holder)
          : world.get(ref.holder);
        const component = world.registry.component(ref.component);
        if (holder === undefined || component === undefined) continue;
        const data = restoreData(world, component.fields, ref.data);
        world.add(holder, component.name, data as never);
      }
      syncHierarchy(world);
      touchWorkingDocument(world);
    },
  };
}

/** Sets `name.value` (adding `name` when missing); undo restores the old name or removes it. */
export function renameCommand(uid: string, name: string): EditorCommand {
  const inner = { current: null as EditorCommand | null };
  return {
    label: `Rename ${uid}`,
    do(world) {
      const entity = requireEntity(world, uid);
      inner.current = setComponentCommand(uid, "name", { ...(entity.name ?? {}), value: name });
      inner.current.do(world);
    },
    undo(world) {
      inner.current?.undo(world);
    },
  };
}

/**
 * Reparents `uid` under `parentUid` (null: unparent), keeping its world transform: the local
 * offsets in `parent` are computed from the parent's transform.
 */
export function reparentCommand(uid: string, parentUid: string | null): EditorCommand {
  let previous: { parent: unknown; transform: unknown } | null = null;
  return {
    label: parentUid === null ? `Unparent ${uid}` : `Parent ${uid} to ${parentUid}`,
    do(world) {
      const entity = requireEntity(world, uid);
      const parentFields = world.registry.component("parent")!.fields;
      const transformFields = world.registry.component("transform")!.fields;
      let parent: Entity | undefined;
      if (parentUid !== null) {
        parent = requireEntity(world, parentUid);
        if (withDescendants(world, [entity]).includes(parent)) {
          throw new Error(`"${parentUid}" is "${uid}" or one of its children.`);
        }
        if (parent.transform === undefined) throw new Error(`"${parentUid}" has no transform.`);
      }
      previous = {
        parent: entity.parent === undefined
          ? undefined
          : captureData(world, parentFields, entity.parent),
        transform: entity.transform === undefined
          ? undefined
          : captureData(world, transformFields, entity.transform),
      };
      if (parent === undefined) {
        if (entity.parent !== undefined) world.remove(entity, "parent");
      } else {
        world.add(entity, "parent", localOffsets(entity, parent));
      }
      syncHierarchy(world);
    },
    undo(world) {
      if (previous === null) return;
      const entity = requireEntity(world, uid);
      const parentFields = world.registry.component("parent")!.fields;
      const transformFields = world.registry.component("transform")!.fields;
      if (previous.parent === undefined) {
        if (entity.parent !== undefined) world.remove(entity, "parent");
      } else {
        world.add(entity, "parent", restoreData(world, parentFields, previous.parent) as never);
      }
      if (previous.transform !== undefined) {
        world.add(
          entity,
          "transform",
          restoreData(world, transformFields, previous.transform) as never,
        );
      }
    },
  };
}

/** The `parent` data that keeps `child`'s world transform under `parent`. */
function localOffsets(child: Entity, parent: Entity) {
  const p = parent.transform!;
  const c = child.transform ?? {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    scale: { x: 1, y: 1, z: 1 },
  };
  const inverse = quat.conjugate({ x: 0, y: 0, z: 0, w: 1 }, p.rotation);
  const delta = vec3.sub(vec3.create(), c.position, p.position);
  const local = vec3.applyQuat(vec3.create(), delta, inverse);
  const safe = (v: number) => (v === 0 ? 1 : v);
  return {
    entity: parent.id,
    position: {
      x: local.x / safe(p.scale.x),
      y: local.y / safe(p.scale.y),
      z: local.z / safe(p.scale.z),
    },
    rotation: quat.normalize(
      { x: 0, y: 0, z: 0, w: 1 },
      quat.multiply({ x: 0, y: 0, z: 0, w: 1 }, inverse, c.rotation),
    ),
    scale: {
      x: c.scale.x / safe(p.scale.x),
      y: c.scale.y / safe(p.scale.y),
      z: c.scale.z / safe(p.scale.z),
    },
  };
}
