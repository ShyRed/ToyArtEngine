/**
 * Player Characters per slot (M20 contract §9.2; lazy): System `engine.localPlayerSpawns`
 * (preTick, after input.latch) spawns a Character for every Local Player 1–3 from the Tick of its
 * `joinTick`, and despawns the Characters it spawned once their slot has left. Slot 0's Character
 * always comes from the Level.
 *
 * - A Character authored in the Level for slot `k` (`playerInput.slot: k`) is used instead of
 *   spawning one; it is never despawned by a leave (it is inert while slot `k` is not joined).
 * - The Prefab is `localPlayers.prefab`, else the Project's `multiplayer.playerPrefab`, else the
 *   Prefab slot 0's Character was spawned from (`prefabInstance.prefab`). Without one, TAE9029 is
 *   logged once per join and the slot stays without a Character.
 * - When slot 0's Character is an instance of that same Prefab in the current Level document, its
 *   Level patch is applied too (minus the Stable ID, `name`, `transform`, `atSpawnPoint`, `playerInput`
 *   and minus Components that hold Entity references, whose Stable IDs would point at slot 0's
 *   neighbours), so Players 2–4 get what the Level changed on Player 1 (movement mode, respawn
 *   point, ...). A code Level has no document and adds nothing.
 * - The spawn is placed beside the group by the §9.3 placement rule, or at the Level's default
 *   Spawn Point when no other Character exists; `playerInput.slot` is set and `atSpawnPoint`
 *   removed (portals and Spawn Points keep moving slot 0's Character only).
 *
 * Deterministic: it reads only the Player list (`joinTick`, recorded input) and simulation state.
 *
 * @module
 */

import { type EntityId, getLogger, type SpawnData, type Vec3, type World } from "@toyart/core";
import { spawnPrefab } from "@toyart/world";
import { engineErrors } from "../engine_errors.ts";
import type { GroupPlacement } from "./group_placement.ts";
import { localPlayerCharacter } from "./local_player_characters.ts";

const log = getLogger("engine");

/** Keys of slot 0's Level entry that are never copied onto a joining slot's Character. */
const NOT_COPIED = new Set(["id", "uid", "name", "transform", "atSpawnPoint", "playerInput"]);

/** Spawns and despawns the Characters of Local Players 1–3. */
export class SlotSpawns {
  readonly #world: World;
  readonly #placement: GroupPlacement;
  readonly #prefab: () => string | null;
  /** Characters this runtime spawned, by slot. */
  readonly #spawned = new Map<number, EntityId>();
  /** Slots whose join already reported TAE9029 (cleared when they leave). */
  readonly #reported = new Set<number>();
  readonly #at: Vec3 = { x: 0, y: 0, z: 0 };

  /** `prefab` resolves the configured Prefab (options, then the Project) or null. */
  constructor(world: World, placement: GroupPlacement, prefab: () => string | null) {
    this.#world = world;
    this.#placement = placement;
    this.#prefab = prefab;
  }

  /** The Character this runtime spawned for `slot`, or undefined. */
  spawnedFor(slot: number): EntityId | undefined {
    return this.#spawned.get(slot);
  }

  /** `engine.localPlayerSpawns` at Tick `tick`. */
  tick(tick: number): void {
    const world = this.#world;
    const localPlayers = world.resource("localPlayers");
    // Deleting the current entry while iterating a Map or Set is safe and allocates nothing.
    for (const [slot, id] of this.#spawned) {
      const entity = world.get(id);
      if (localPlayers.player(slot) !== null && entity !== undefined) continue;
      if (entity !== undefined) world.despawn(entity);
      this.#spawned.delete(slot);
    }
    for (const slot of this.#reported) {
      if (localPlayers.player(slot) === null) this.#reported.delete(slot);
    }
    const players = localPlayers.players;
    for (let index = 0; index < players.length; index++) {
      const player = players[index];
      if (player.slot === 0 || player.joinTick > tick || this.#spawned.has(player.slot)) continue;
      if (localPlayerCharacter(world, player.slot) !== null) continue;
      this.#spawn(player.slot);
    }
  }

  /** Spawns the Character of `slot` (or reports TAE9029 once). */
  #spawn(slot: number): void {
    const world = this.#world;
    const prefab = this.#prefab() ?? this.#slot0Prefab();
    if (prefab === null) {
      if (!this.#reported.has(slot)) {
        this.#reported.add(slot);
        log.error(engineErrors.noPlayerCharacterPrefab({ slot }));
      }
      return;
    }
    const at = this.#at;
    if (!this.#placement.place(null, at)) this.#defaultSpawnPoint(at);
    const id = spawnPrefab(world, prefab, {
      at: { x: at.x, y: at.y, z: at.z },
      patch: { ...this.#slot0LevelPatch(prefab), playerInput: { slot } },
    });
    const entity = world.get(id);
    if (entity?.atSpawnPoint !== undefined) world.remove(entity, "atSpawnPoint");
    this.#spawned.set(slot, id);
  }

  /** The Prefab slot 0's Character was spawned from (its root), or null. */
  #slot0Prefab(): string | null {
    const id = localPlayerCharacter(this.#world, 0);
    const instance = id === null ? undefined : this.#world.get(id)?.prefabInstance;
    return instance !== undefined && instance.path === "" ? instance.prefab : null;
  }

  /**
   * Slot 0's Level entry patch when that entry is an instance of `prefab` (see the module doc), or
   * an empty patch.
   */
  #slot0LevelPatch(prefab: string): SpawnData {
    const world = this.#world;
    const id = localPlayerCharacter(world, 0);
    const uid = id === null ? undefined : world.resource("stableIds").uidOf(id);
    const document = world.resource("level").document;
    if (uid === undefined || document === null) return {};
    const entry = (document.entities as readonly Readonly<Record<string, unknown>>[]).find(
      (candidate) => candidate.id === uid,
    );
    if (entry === undefined || entry.$prefab !== prefab) return {};
    const patch: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(entry)) {
      if (key.startsWith("$") || NOT_COPIED.has(key)) continue;
      const component = world.registry.component(key);
      if (component === undefined || holdsEntityReferences(component.fields)) continue;
      patch[key] = structuredClone(value);
    }
    return patch as SpawnData;
  }

  /** The Level's Spawn Point named "default" (else the first one, else the origin) into `out`. */
  #defaultSpawnPoint(out: Vec3): void {
    let chosen: { id: EntityId; named: boolean; position: Readonly<Vec3> } | null = null;
    for (const entity of this.#world.entities) {
      const point = entity.spawnPoint;
      const transform = entity.transform;
      if (point === undefined || transform === undefined) continue;
      const named = point.name === "default";
      if (
        chosen === null || (named && !chosen.named) ||
        (named === chosen.named && entity.id < chosen.id)
      ) {
        chosen = { id: entity.id, named, position: transform.position };
      }
    }
    out.x = chosen?.position.x ?? 0;
    out.y = chosen?.position.y ?? 0;
    out.z = chosen?.position.z ?? 0;
  }
}

/** True when a Component's fields contain an Entity reference anywhere (nested fields included). */
function holdsEntityReferences(fields: unknown): boolean {
  if (Array.isArray(fields)) return fields.some(holdsEntityReferences);
  if (typeof fields !== "object" || fields === null) return false;
  if ((fields as { kind?: unknown }).kind === "entity") return true;
  return Object.values(fields).some(holdsEntityReferences);
}
