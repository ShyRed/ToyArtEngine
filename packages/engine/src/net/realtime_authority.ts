/**
 * The M10 part of the realtime wiring that loads with the connection (contract §11, §13.1): the
 * M10 members of `game.room` (`RealtimeRoomExtras`: inventory, invite links, Level changes, saves,
 * ownership) and the Room Level flow. The realtime glue imports this module dynamically in
 * `begin()`, before the first connection, so its code stays out of the eager chunk of a production
 * build (the M06 eager-growth cap); until then `game.room` answers these members like offline.
 *
 * Internal module.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type { EntityMessageDescriptor, RealtimeClient } from "@toyart/net";
import type { LevelDefinition } from "@toyart/world";
import type { GameActions } from "./game_actions.ts";
import type { RealtimeGameRoom } from "./game_room.ts";
import type { InviteLocation } from "./invite_link.ts";
import { RealtimeRoomExtras } from "./room_authority.ts";
import { installRoomLevelFlow, resolveRoomLevel } from "./room_level_flow.ts";

/** What {@link installRealtimeAuthority} wires. */
export interface RealtimeAuthorityOptions {
  readonly client: RealtimeClient;
  readonly room: RealtimeGameRoom;
  readonly actions: GameActions;
  readonly world: () => World | null;
  readonly currentLevel: (world: World) => string;
  readonly levels: Readonly<Record<string, LevelDefinition>> | undefined;
  readonly location: () => InviteLocation | null;
  /** The glue's Entity message registration (works before the World is attached). */
  readonly onEntityMessage: <T>(
    message: EntityMessageDescriptor<T>,
    handler: (world: World, entity: EntityId, payload: T, fromPlayerId: number) => void,
  ) => () => void;
}

/** Sets the realtime M10 members on `game.room` and installs the Level flow; returns the uninstall. */
export function installRealtimeAuthority(options: RealtimeAuthorityOptions): () => void {
  const { client, room } = options;
  const online = () => room.status !== "offline";
  const extras = new RealtimeRoomExtras({
    client,
    online,
    world: options.world,
    actions: options.actions,
    location: options.location,
    onEntityMessage: options.onEntityMessage,
  });
  room.setExtras(extras);
  const stopLevelFlow = installRoomLevelFlow({
    client,
    world: options.world,
    currentLevel: options.currentLevel,
    resolveLevel: (key) => resolveRoomLevel(key, options.levels),
    notify: () => room.changed(),
    leaveRoom: () => room.leave(),
  });
  return () => {
    stopLevelFlow();
    extras.dispose();
  };
}
