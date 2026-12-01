/**
 * The Room Level flow in the engine (NET-28, M10 contract §11.2): the client side of a server-driven
 * Level change.
 *
 * - `LevelChange`: request the Room's Level through `level.request` with a fade (replication has
 *   already stopped owned updates), then send `LevelReady` once it is live. The `waitingForPlayers`
 *   Screen shows from the `LevelChange` until `LevelStart` (`game.room.levelFlow`).
 * - `LevelStart`: replication teleports the Player Character to the spawn and resumes owned
 *   updates; the flow only tells `game.room` listeners.
 * - `RoomJoined` while a change runs (`levelChangeId` ≠ 0): load the Room's Level and report ready
 *   like after a `LevelChange`. `RoomJoined` for a Level other than the loaded one (an invite link,
 *   a Room id): load the Room's Level first (a cut).
 *
 * A `LevelChange` the server resends (after a resumed connection, `Room.ApplyResume`) for the change
 * this client already loaded and reported is not loaded again: reloading would wipe the Player
 * Character's spawn and the `EditOps{full}` that may already have arrived for it. The flow answers
 * with `LevelReady` again instead; a resend while the load still runs waits for that load.
 *
 * A Level that cannot be resolved or loaded during a change is TAE8117: logged as an error, and the
 * client leaves the Room. Room Levels are Level keys (`levelKeyOf`): Asset IDs load as they are,
 * code Levels by matching the key of a `createGame({ levels })` entry.
 *
 * Internal module.
 *
 * @module
 */

import { isAssetId } from "@toyart/assets";
import { getLogger, isToyArtError, type World } from "@toyart/core";
import { type RealtimeClient, realtimeErrors } from "@toyart/net";
import type { LevelDefinition, LevelSource, LevelTransition } from "@toyart/world";
import { levelKeyOf } from "./realtime_options.ts";

/** The fade of a server-driven Level change, per direction (TUNED, like a Level portal's default). */
export const LEVEL_CHANGE_FADE_S = 0.35;

/** The Level to load for a Room Level key, or null when this Game has no such Level. */
export function resolveRoomLevel(
  key: string,
  levels: Readonly<Record<string, LevelDefinition>> = {},
): LevelSource | null {
  for (const [name, definition] of Object.entries(levels)) {
    if (levelKeyOf(definition.id ?? definition.name) === key || levelKeyOf(name) === key) {
      return definition;
    }
  }
  return isAssetId(key) ? key : null;
}

/** What {@link installRoomLevelFlow} needs. */
export interface RoomLevelFlowOptions {
  readonly client: RealtimeClient;
  /** The Game's World once attached, else null (messages before that are ignored). */
  readonly world: () => World | null;
  /** The loaded Level's key (`createCurrentLevelKey`). */
  readonly currentLevel: (world: World) => string;
  /** The Room Level key → the Level to load (see {@link resolveRoomLevel}). */
  readonly resolveLevel: (key: string) => LevelSource | null;
  /** Tells `game.room` listeners (the Screens) that the flow moved. */
  readonly notify: () => void;
  /** Leaves the Room after a failed change (TAE8117). */
  readonly leaveRoom: () => Promise<void>;
}

/** Listens to the client's Level flow messages; returns the uninstall function. */
export function installRoomLevelFlow(options: RoomLevelFlowOptions): () => void {
  const { client } = options;
  const log = getLogger("net");
  /** The change the engine loads for, so a newer change wins over an older load. */
  let loadingChange = 0;
  /** The change a load runs for right now (0: none). */
  let runningLoad = 0;
  /** The change whose `LevelReady` went out and whose `LevelStart` has not come (0: none). */
  let reportedChange = 0;

  const failChange = (level: string, reason: string) => {
    log.error(realtimeErrors.levelChangeFailed({ level, reason }));
    options.leaveRoom().catch(() => {
      // The client's status and Screens tell the Player.
    });
  };

  /** Loads `key` for change `changeId`, then reports ready unless a newer change started. */
  const loadForChange = async (changeId: number, key: string, transition: LevelTransition) => {
    loadingChange = changeId;
    const world = options.world();
    const source = options.resolveLevel(key);
    if (world === null) return;
    if (source === null) {
      failChange(key, "this Game has no Level with that key");
      return;
    }
    runningLoad = changeId;
    try {
      await requestLevel(world, source, transition);
    } catch (error) {
      if (loadingChange !== changeId) return;
      failChange(key, isToyArtError(error) ? `${error.code}: ${error.what}` : String(error));
      return;
    } finally {
      if (runningLoad === changeId) runningLoad = 0;
    }
    const flow = client.levelFlow;
    if (loadingChange !== changeId || flow.phase !== "loading" || flow.changeId !== changeId) {
      return; // a newer change, a LevelStart or a leave came first
    }
    reportReady(changeId, key);
  };

  /** Sends `LevelReady` for a change whose Level is live. */
  const reportReady = (changeId: number, key: string) => {
    reportedChange = changeId;
    try {
      client.sendLevelReady(changeId, key);
    } catch (error) {
      log.warn(error instanceof Error ? error.message : String(error)); // dropped: reconnect resends
    }
    options.notify();
  };

  /** True when `LevelChange` repeats the change this client loads or already reported ready. */
  const isResend = (changeId: number, key: string): boolean => {
    if (changeId === runningLoad) return true; // the running load reports ready when it ends
    const world = options.world();
    return changeId === reportedChange && world !== null && options.currentLevel(world) === key;
  };

  const forgetChange = () => {
    loadingChange = 0;
    reportedChange = 0;
  };

  const unsubscribe = [
    client.on("LevelChange", (change) => {
      if (!isResend(change.changeId, change.level)) {
        options.notify();
        void loadForChange(change.changeId, change.level, fadeTransition());
      } else if (change.changeId === runningLoad) {
        options.notify();
      } else {
        reportReady(change.changeId, change.level);
      }
    }),
    client.on("LevelStart", () => {
      forgetChange();
      options.notify();
    }),
    client.on("RoomLeft", forgetChange),
    client.on("Welcome", (welcome) => {
      if (!welcome.resumed || welcome.room === null) forgetChange();
    }),
    client.on("RoomJoined", (joined) => {
      reportedChange = 0;
      const flow = client.levelFlow;
      if (flow.phase === "loading") {
        void loadForChange(flow.changeId, flow.level, { kind: "cut" });
        return;
      }
      const world = options.world();
      const key = joined.room.level;
      if (world === null || key === options.currentLevel(world)) return;
      const source = options.resolveLevel(key);
      if (source === null) {
        log.warn(
          `The Room plays Level "${key}", which this Game does not have; the Player Character is not placed until it loads that Level.`,
        );
        return;
      }
      requestLevel(world, source, { kind: "cut" }).catch((error) => {
        log.error(
          realtimeErrors.levelChangeFailed({
            level: key,
            reason: isToyArtError(error) ? `${error.code}: ${error.what}` : String(error),
          }),
        );
      });
    }),
  ];
  return () => {
    for (const stop of unsubscribe) stop();
  };
}

/** The fade of a Level change. */
function fadeTransition(): LevelTransition {
  return { kind: "fade", durationS: LEVEL_CHANGE_FADE_S };
}

/** Requests `source` and waits until it is live. */
async function requestLevel(
  world: World,
  source: LevelSource,
  transition: LevelTransition,
): Promise<void> {
  const control = world.resource("level");
  control.request(source, { transition });
  await control.ready;
}
