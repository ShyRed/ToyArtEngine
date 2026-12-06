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
 * - The spawn is placed beside the group by the §9.3 placement rule, or at the Level's default
 *   Spawn Point when no other Character exists; `playerInput.slot` is set and `atSpawnPoint`
 *   removed (portals and Spawn Points keep moving slot 0's Character only).
 *
 * Deterministic: it reads only the Player list (`joinTick`, recorded input) and simulation state.
 *
 * @module
 */

import { type EntityId, getLogger, type Vec3, type World } from "@toyart/core";
import { spawnPrefab } from "@toyart/world";
import { engineErrors } from "../engine_errors.ts";
import type { GroupPlacement } from "./group_placement.ts";
import { localPlayerCharacter } from "./local_player_characters.ts";

const log = getLogger("engine");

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
      patch: { playerInput: { slot } },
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
