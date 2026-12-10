/**
 * The `multiplayer` options (M09 contract §11.1) of `defineProject` and `createGame`, their
 * resolution (the Game option wins key by key over the Project's) and the Level key a Room is
 * named by.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type { RealtimeEncoding, RemoteSpawn, RoomInfo } from "@toyart/net";
import type { ScreenDefinition } from "@toyart/ui";

/** The five connection Screens (UI-17, §11.4). */
export type ConnectionScreenKind =
  | "connecting"
  | "reconnecting"
  | "roomFull"
  | "versionMismatch"
  | "kicked"
  /** M10 §13.4: a Level change waits for the other Players to load (until `LevelStart`). */
  | "waitingForPlayers";

/** Every connection Screen kind, in the order of §11.4. */
export const CONNECTION_SCREEN_KINDS: readonly ConnectionScreenKind[] = /* @__PURE__ */ Object
  .freeze([
    "connecting",
    "reconnecting",
    "roomFull",
    "versionMismatch",
    "kicked",
    "waitingForPlayers",
  ]);

/** What a connection Screen (the engine's or a Game's replacement) receives as props. */
export interface ConnectionScreenProps {
  readonly kind: ConnectionScreenKind;
  /** The Game's Room (status, realtime client, join methods). */
  readonly room: ConnectionScreenRoom;
  /** `kicked`: why the server closed the connection ("kicked" or "replaced"); "" otherwise. */
  readonly reason: string;
  /**
   * `versionMismatch` after TAE8123 (M17 §4.4): this client's and the server's engine versions;
   * null otherwise (a protocol mismatch, TAE8102, and every other kind).
   */
  readonly engineVersions: EngineVersions | null;
  /** The Screen's buttons: retry now, try again, a new Room, reload, reconnect. */
  readonly actions: ConnectionScreenActions;
}

/** The two engine versions of a refused Hello (M17 §4.4). */
export interface EngineVersions {
  /** This client's `ENGINE_VERSION`. */
  readonly client: string;
  /** The server's engine version (`Refused.serverEngineVersion`). */
  readonly server: string;
}

/** The part of `game.room` a connection Screen reads. */
export interface ConnectionScreenRoom {
  readonly status: string;
  readonly info: RoomInfo | null;
  /** Reconnect attempts since the drop (1 for the first). */
  readonly attempt: number;
  /** Milliseconds until the next attempt while reconnecting, else null. */
  readonly nextAttemptInMs: number | null;
}

/** The actions behind the connection Screens' buttons. */
export interface ConnectionScreenActions {
  /** `reconnecting`: start the next attempt now. */
  retryNow(): void;
  /** `roomFull`: try the same join again. */
  tryAgain(): void;
  /** `roomFull`: create a new public Room of the current Level and join it. */
  newRoom(): void;
  /** `versionMismatch`: `location.reload()`. */
  reload(): void;
  /** `kicked`: connect again and rejoin the Room. */
  reconnect(): void;
}

/** Multiplayer options of a Project (`defineProject`) and a Game (`createGame`), §11.1. */
export interface MultiplayerOptions {
  /**
   * "auto" (default for browser Games): start once the Game server answered the session restore;
   * "off": never. Headless Games default to "off".
   */
  readonly mode?: "auto" | "off";
  /**
   * "quick" (default): `#join=CODE` in the URL fragment joins that Room, else QuickJoin of the
   * current Level; "manual": the Game calls game.room.*.
   */
  readonly join?: "quick" | "manual";
  /** Wire encoding of the realtime connection. Default "msgpack". */
  readonly encoding?: RealtimeEncoding;
  /** Prefab reported for the Player Character when it is not a Prefab instance itself. */
  readonly playerPrefab?: string;
  /** Replicated Components, added to DEFAULT_REPLICATED (`characterState`). */
  readonly replicate?: readonly string[];
  /** Components removed from default Remote Copies, added to DEFAULT_REMOTE_STRIP. */
  readonly remoteStrip?: readonly string[];
  /**
   * M10 §13.4: Components removed from bound remote networked Entities besides the body switch to
   * kinematic. Default none.
   */
  readonly networkedStrip?: readonly string[];
  /** Builds Remote Copies yourself instead of the default (Prefab, else a clone of the local one). */
  readonly spawnRemote?: (world: World, spawn: RemoteSpawn) => EntityId;
  /**
   * Replace default connection Screens by kind (the engine pushes the Game's Screen with
   * {@link ConnectionScreenProps} instead), or false for none.
   */
  readonly screens?:
    | Partial<Record<ConnectionScreenKind, ScreenDefinition<ConnectionScreenProps>>>
    | false;
  /** How far behind the server clock Remote Copies are shown, ms. Default 100. */
  readonly interpolationDelayMs?: number;
  /** How long a Remote Copy keeps moving by its last velocity when Snapshots are late, ms. Default 250. */
  readonly extrapolationLimitMs?: number;
  /**
   * M17 §5.3: how the engine shows Server Notices (a server operator's broadcast): "toast"
   * (default) through `ui.toasts.show`; "none" leaves them to `game.room.onNotice`. Headless Games
   * never toast.
   */
  readonly serverNotices?: "toast" | "none";
}

/** MultiplayerOptions with the defaults applied. */
export interface ResolvedMultiplayer {
  readonly mode: "auto" | "off";
  readonly join: "quick" | "manual";
  readonly encoding: RealtimeEncoding;
  readonly playerPrefab: string | undefined;
  readonly replicate: readonly string[];
  readonly remoteStrip: readonly string[];
  readonly networkedStrip: readonly string[];
  readonly spawnRemote: MultiplayerOptions["spawnRemote"];
  readonly screens: MultiplayerOptions["screens"];
  readonly interpolationDelayMs: number | undefined;
  readonly extrapolationLimitMs: number | undefined;
  /** "none" for headless Games whatever the options say (they never toast). */
  readonly serverNotices: "toast" | "none";
}

/**
 * The Project's options with the Game's over them, key by key (§11.1); then the defaults. Headless
 * Games default to `mode: "off"`, browser Games to "auto".
 */
export function resolveMultiplayer(
  project: MultiplayerOptions | undefined,
  game: MultiplayerOptions | undefined,
  kind: "browser" | "headless",
): ResolvedMultiplayer {
  const pick = <K extends keyof MultiplayerOptions>(key: K): MultiplayerOptions[K] =>
    game?.[key] !== undefined ? game[key] : project?.[key];
  return {
    mode: pick("mode") ?? (kind === "browser" ? "auto" : "off"),
    join: pick("join") ?? "quick",
    encoding: pick("encoding") ?? "msgpack",
    playerPrefab: pick("playerPrefab"),
    replicate: pick("replicate") ?? [],
    remoteStrip: pick("remoteStrip") ?? [],
    networkedStrip: pick("networkedStrip") ?? [],
    spawnRemote: pick("spawnRemote"),
    screens: pick("screens"),
    interpolationDelayMs: pick("interpolationDelayMs"),
    extrapolationLimitMs: pick("extrapolationLimitMs"),
    serverNotices: kind === "headless" ? "none" : pick("serverNotices") ?? "toast",
  };
}

/**
 * The Level key of a Level name or Asset ID as the server accepts it
 * (`^[a-z0-9][a-z0-9._/-]{0,127}$`): Asset IDs pass unchanged, camelCase code Level names become
 * kebab case (`platformerCourse` → `platformer-course`), spaces become `-`, anything else outside
 * the pattern is dropped. "" for null.
 */
export function levelKeyOf(level: string | null): string {
  if (level === null) return "";
  return level
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/\s+/g, "-")
    .toLowerCase()
    .replace(/[^a-z0-9._/-]/g, "")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 128);
}

/**
 * A reader of the current Level's key (§11.1 `currentLevel`): the Level's Asset ID when it was
 * loaded from one, else its name, through {@link levelKeyOf}; "" before the first Level or without
 * the world Plugin. The reader remembers the last key, so replication can call it every Tick
 * without building strings.
 */
export function createCurrentLevelKey(): (world: World) => string {
  let lastSource: string | null = null;
  let lastKey = "";
  let hasLevel: boolean | undefined;
  return (world) => {
    hasLevel ??= world.registry.resources().some((resource) => resource.name === "level");
    if (!hasLevel) return "";
    const level = world.resource("level");
    const source = level.currentId ?? level.current;
    if (source !== lastSource) {
      lastSource = source;
      lastKey = levelKeyOf(source);
    }
    return lastKey;
  };
}
