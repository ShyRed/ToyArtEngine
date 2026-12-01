/**
 * Marbles: the starter's collectible. The Level document places marbles (the `prefab.marble`
 * Prefab: a sphere on a pickup sensor with the `marble` Component); the Player collects one by
 * touching it.
 *
 * - Offline the client decides: the touched marble is despawned and counted locally.
 * - In a Room the server decides: touching a marble calls the Game Action `CollectMarble`; its Rule
 *   Handler (`Server/Rules/CollectMarbleHandler.cs`) checks the reach, puts the marble into the
 *   Player's inventory and removes it from the Game World's Edit Layer, which despawns it on every
 *   client. `R` drops one again (`DropMarble`, see `marble_drops.ts`).
 *
 * - Component `marble`: marks an Entity as a collectible marble (plain data, no fields yet).
 * - Resource `marbles`: the offline count, the Level's total and the online bookkeeping.
 * - Level Script `countMarbles`: runs after the Level's Entities spawn and counts its marbles.
 * - System `collectMarbles`: collects a touched marble (locally or through the server).
 *
 * @module
 */

import {
  type ComponentData,
  defineComponent,
  defineResource,
  defineSystem,
  type LevelScript,
  type ResourceData,
  type World,
} from "@toyart/engine";
import { CollectMarble } from "./generated/game_protocol.g.ts";
import { joinedRoom, warnFailed } from "./online.ts";

/** The marble's item id in the inventory (a row of `content/tables/items.table.json`). */
export const MARBLE_ITEM = "marble";

/** A marble this Player dropped is not collected again until the Player is this far away (m). */
export const DROP_CLEARANCE_M = 1;

/** A collectible marble: put it on a sensor collider on layer `pickup`, in a Level document. */
export const Marble = defineComponent("marble", {
  doc: "A collectible marble on a sensor collider (layer pickup). The Player collects it by touch.",
  fields: {},
});

/** Resource "marbles": the Player's progress in the current Level. */
export const Marbles = defineResource("marbles", {
  doc:
    "Marbles collected offline in the current Level, how many it holds, and the Stable IDs of marbles being collected or just dropped online.",
  create: () => ({
    collected: 0,
    total: 0,
    /** Stable IDs whose CollectMarble call is still running. */
    requested: [] as string[],
    /** Stable IDs this Player just dropped: not collected until the Player walked away. */
    dropped: [] as string[],
  }),
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    marble: ComponentData<typeof Marble>;
  }
  interface ResourceTypes {
    marbles: ResourceData<typeof Marbles>;
  }
}

/** Level Script: resets the count and counts the marbles the Level document placed. */
export const countMarbles: LevelScript = (world) => {
  const marbles = world.resource("marbles");
  marbles.collected = 0;
  marbles.total = world.query({ with: ["marble"] }).entities.length;
  marbles.requested.length = 0;
  marbles.dropped.length = 0;
};

/** The marbles the Player holds: the inventory in a Room, else the offline count. */
export function heldMarbles(world: World): number {
  const online = joinedRoom(world);
  return online === null ? world.resource("marbles").collected : online.room.inventory.count(
    MARBLE_ITEM,
  );
}

/** All marbles the Player can know of: held plus lying in the Level (online), else the Level's total. */
export function marbleTotal(world: World): number {
  if (joinedRoom(world) === null) return world.resource("marbles").total;
  return heldMarbles(world) + world.query({ with: ["marble"] }).entities.length;
}

/**
 * postTick, after physics wrote back: a `triggerEntered` of a `marble` by an Entity with
 * `playerInput` (the Player's Character) collects the marble.
 */
export const collectMarbles = defineSystem({
  doc:
    "The Player touching a marble collects it: offline despawn and count it; in a Room ask the server (CollectMarble).",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  run(world, { events }) {
    forgetDropsLeftBehind(world);
    const online = joinedRoom(world);
    for (const hit of events.read("triggerEntered")) {
      if (hit.trigger === null || hit.other === null) continue;
      const marble = world.get(hit.trigger);
      if (marble?.marble === undefined) continue;
      if (world.get(hit.other)?.playerInput === undefined) continue;
      if (online === null) {
        world.despawn(marble);
        world.resource("marbles").collected += 1;
        continue;
      }
      const stableId = world.resource("stableIds").uidOf(marble.id);
      if (stableId !== undefined) requestCollect(world, online.actions, stableId);
    }
  },
});

/** Calls CollectMarble once per marble; the server's Edit Layer op despawns it when it succeeds. */
function requestCollect(
  world: World,
  actions: NonNullable<ReturnType<typeof joinedRoom>>["actions"],
  stableId: string,
): void {
  const marbles = world.resource("marbles");
  if (marbles.requested.includes(stableId) || marbles.dropped.includes(stableId)) return;
  marbles.requested.push(stableId);
  actions.call(CollectMarble, { stableId })
    .catch((error) => warnFailed(world, "Collecting a marble failed", error))
    .finally(() => {
      const at = marbles.requested.indexOf(stableId);
      if (at >= 0) marbles.requested.splice(at, 1);
    });
}

/** Drops a just-dropped marble from the ignore list once the Player is clear of it (or it is gone). */
function forgetDropsLeftBehind(world: World): void {
  const dropped = world.resource("marbles").dropped;
  if (dropped.length === 0) return;
  const player = world.query({ with: ["playerInput", "transform"] }).entities[0];
  const stableIds = world.resource("stableIds");
  for (let i = dropped.length - 1; i >= 0; i--) {
    const id = stableIds.get(dropped[i]);
    const marble = id === undefined ? undefined : world.get(id);
    // Not spawned yet: the Edit Layer op is on its way (the list is cleared with the Level).
    if (marble === undefined) continue;
    if (player === undefined || marble.transform === undefined) {
      dropped.splice(i, 1);
      continue;
    }
    const dx = marble.transform.position.x - player.transform.position.x;
    const dz = marble.transform.position.z - player.transform.position.z;
    if (dx * dx + dz * dz > DROP_CLEARANCE_M * DROP_CLEARANCE_M) dropped.splice(i, 1);
  }
}
