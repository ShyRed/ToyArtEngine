/**
 * The link between the Game's Systems and its Room. Systems only receive the World, while the Room
 * (`game.room`) and the Game Actions (`game.actions`) live on the Game, so the page calls
 * {@link connectOnline} once after `createGame` and the Systems read the `online` Resource.
 *
 * The Gameplay Kit needs none of this: it finds the Game by itself for its built-in Game Actions
 * (`PickUp`, `ChooseDialogue`). The link is for the Game's own Game Action, `OpenGate` (`gate.ts`).
 *
 * Offline (no Game server, `multiplayer.mode: "off"`, headless tests) the link stays empty or its
 * Room has no `info`, and every System plays the single-player way.
 *
 * @module
 */

import {
  defineResource,
  type GameActions,
  type GameRoom,
  type ResourceData,
  type World,
} from "@toyart/engine";

/** What the `online` Resource holds. */
export interface OnlineLink {
  /** `game.room`, or null before {@link connectOnline}. */
  room: GameRoom | null;
  /** `game.actions`, or null before {@link connectOnline}. */
  actions: GameActions | null;
}

/** Resource "online": the Room and the Game Actions, for Systems. */
export const Online = defineResource("online", {
  doc: "The Game's Room and Game Actions for Systems (set by connectOnline); empty offline.",
  create: (): OnlineLink => ({ room: null, actions: null }),
});

declare module "@toyart/core" {
  interface ResourceTypes {
    online: ResourceData<typeof Online>;
  }
}

/** The parts of a Game the link needs (a browser or a headless Game). */
export interface OnlineGame {
  readonly world: World;
  readonly room: GameRoom;
  readonly actions: GameActions;
}

/** Links the Game's Room and Game Actions to its Systems. Call it once after `createGame`; returns the unlink function. */
export function connectOnline(game: OnlineGame): () => void {
  const link = game.world.resource("online");
  link.room = game.room;
  link.actions = game.actions;
  return () => {
    link.room = null;
    link.actions = null;
  };
}

/** The Game Actions while this client is in a Room, else null (play offline). */
export function joinedActions(world: World): GameActions | null {
  const link = world.resource("online");
  if (link.room === null || link.actions === null || link.room.info === null) return null;
  return link.actions;
}
