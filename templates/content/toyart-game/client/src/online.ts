/**
 * The link between the Game's Systems and its Room. Systems only receive the World, while the Room
 * (`game.room`) and the Game Actions (`game.actions`) live on the Game, so the page calls
 * {@link connectOnline} once after `createGame` and the Systems read the `online` Resource.
 * `connectOnline` also installs the Game's menus (`ui/game_screens.ts`): the title over the live
 * playroom, pause and settings.
 *
 * Offline (no Game server, `multiplayer.mode: "off"`, headless tests) the link stays empty or its
 * Room has no `info`, and every System plays the single-player way.
 *
 * @module
 */

import {
  type BrowserGame,
  defineResource,
  type GameActions,
  type GameRoom,
  type HeadlessGame,
  isToyArtError,
  type ResourceData,
  type World,
} from "@toyart/engine";
import { Bump } from "./generated/game_protocol.g.ts";
import { applyBump } from "./toy_bumps.ts";
import { installGameScreens } from "./ui/game_screens.ts";

/** What the `online` Resource holds. */
export interface OnlineLink {
  /** `game.room`, or null before {@link connectOnline}. */
  room: GameRoom | null;
  /** `game.actions`, or null before {@link connectOnline}. */
  actions: GameActions | null;
  /** Writes a warning (the Game's logger); a no-op before {@link connectOnline}. */
  warn: (message: string) => void;
}

/** Resource "online": the Room and the Game Actions, for Systems. */
export const Online = defineResource("online", {
  doc: "The Game's Room and Game Actions for Systems (set by connectOnline); empty offline.",
  create: (): OnlineLink => ({ room: null, actions: null, warn: () => {} }),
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
  readonly log: { warn(message: string): void };
}

/**
 * Links the Game to its Systems ({@link linkOnline}) and installs the Game's menus. Call it once
 * after `createGame`; returns the function that undoes both.
 */
export function connectOnline(game: BrowserGame | HeadlessGame): () => void {
  const unlink = linkOnline(game);
  const screens = installGameScreens(game);
  return () => {
    screens?.dispose();
    unlink();
  };
}

/**
 * Links the Game's Room and Game Actions to its Systems and handles the Entity messages sent to
 * Entities this client owns (`Bump`); returns the unlink function.
 */
export function linkOnline(game: OnlineGame): () => void {
  const link = game.world.resource("online");
  link.room = game.room;
  link.actions = game.actions;
  link.warn = (message) => game.log.warn(message);
  const stopBumps = game.room.onEntityMessage(Bump, applyBump);
  return () => {
    stopBumps();
    link.room = null;
    link.actions = null;
    link.warn = () => {};
  };
}

/** The Room and the Game Actions while this client is in a Room, else null (play offline). */
export function joinedRoom(
  world: World,
): { readonly room: GameRoom; readonly actions: GameActions } | null {
  const link = world.resource("online");
  if (link.room === null || link.actions === null || link.room.info === null) return null;
  return { room: link.room, actions: link.actions };
}

/** Logs a failed Game Action with its localized text (TAE8112) or its own message. */
export function warnFailed(world: World, what: string, error: unknown): void {
  const link = world.resource("online");
  const text = link.actions !== null && isToyArtError(error, "TAE8112")
    ? link.actions.localize(error as Parameters<GameActions["localize"]>[0])
    : error instanceof Error
    ? error.message
    : String(error);
  link.warn(`${what}: ${text}`);
}
