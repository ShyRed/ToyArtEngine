/**
 * The link between the Game's Systems and the Game handle. Systems only receive the World, while
 * the Room (`game.room`), the Game Actions (`game.actions`) and Build Mode need the Game, so the
 * page calls {@link connectOnline} once after `createGame` and the Systems read the `online` and
 * `building` Resources.
 *
 * `connectOnline` also installs the engine's default Screens (the title, pause, settings, Room
 * browser and account, from `@toyart/engine/screens`; options in `ui/screens.ts`).
 *
 * Offline (no Game server, `multiplayer.mode: "off"`, headless tests) the Room has no `info`, and
 * every System plays the single-player way.
 *
 * @module
 */

import {
  defineResource,
  type Game,
  type GameActions,
  type GameRoom,
  isToyArtError,
  type ResourceData,
  type World,
} from "@toyart/engine";
import { installDefaultScreens } from "@toyart/engine/screens";
import { connectBuilding } from "./building.ts";
import { screensOptions } from "./ui/screens.ts";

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

/**
 * Links the Game's Room, Game Actions and Build Mode to its Systems and installs the default
 * Screens (the title in the browser; Escape or gamepad Start opens the pause menu). Call it once
 * after `createGame`; returns the unlink function.
 */
export function connectOnline(game: Game): () => void {
  const link = game.world.resource("online");
  link.room = game.room;
  link.actions = game.actions;
  link.warn = (message) => game.log.warn(message);
  const disconnectBuilding = connectBuilding(game);
  // In the browser the title Screen opens over the glade; the Room join runs behind it.
  const screens = installDefaultScreens(game, screensOptions(game.kind));
  return () => {
    screens.dispose();
    disconnectBuilding();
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
