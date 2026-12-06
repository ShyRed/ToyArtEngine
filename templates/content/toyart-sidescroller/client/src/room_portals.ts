/**
 * Portals in a Room. Offline the engine's `levelPortal` System loads the next Level by itself. In a
 * Room that would move only this client, so while a Room is joined this System turns the portals'
 * `enabled` off (the engine then ignores them) and asks the server to change the Room's Level
 * instead (`game.room.changeLevel`, the built-in `ChangeLevel`). Every member then loads the next
 * Level together, and the server sends `LevelComplete` (`Server/Rules/LevelCompleteHooks.cs`).
 *
 * - Resource `roomPortals`: the Level change this client asked for and has no answer for yet.
 * - System `useRoomPortals`: postTick, after physics wrote back, before `engine.levelPortals`.
 *
 * @module
 */

import {
  defineResource,
  defineSystem,
  type EntityId,
  type ResourceData,
  type World,
} from "@toyart/engine";
import { joinedRoom, warnFailed } from "./online.ts";

/** Resource "roomPortals": the Level change this client asked the Room for ("" = none). */
export const RoomPortals = defineResource("roomPortals", {
  doc: "The Level change this client asked the Room for through a portal; empty when none runs.",
  create: () => ({ requested: "" }),
});

declare module "@toyart/core" {
  interface ResourceTypes {
    roomPortals: ResourceData<typeof RoomPortals>;
  }
}

/** True when `entity` is this client's own Player Character (not another Player's Remote Copy). */
function isLocalPlayer(world: World, entity: EntityId): boolean {
  const data = world.get(entity);
  return data?.playerInput !== undefined && data.netRemote === undefined;
}

/** In a Room, a portal entered by this client's Player changes the Room's Level for everyone. */
export const useRoomPortals = defineSystem({
  doc:
    "In a Room: disables levelPortal for the local switch and turns this Player entering a portal into game.room.changeLevel.",
  phase: "postTick",
  after: ["physicsWriteback"],
  before: ["engine.levelPortals"],
  reads: ["triggerEntered"],
  queries: { portals: { with: ["levelPortal"] } },
  run(world, { events, queries }) {
    const online = joinedRoom(world);
    for (const portal of queries.portals) portal.levelPortal.enabled = online === null;
    if (online === null) return;
    const state = world.resource("roomPortals");
    for (const { trigger, other } of events.read("triggerEntered")) {
      if (trigger === null || other === null || state.requested !== "") continue;
      const portal = world.get(trigger)?.levelPortal;
      if (portal === undefined || portal.level === "" || !isLocalPlayer(world, other)) continue;
      state.requested = portal.level;
      online.room.changeLevel(portal.level)
        .catch((error) => warnFailed(world, "The portal could not change the Level", error))
        .finally(() => state.requested = "");
    }
  },
});
