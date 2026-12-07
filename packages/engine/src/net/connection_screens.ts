/**
 * The connection Screens (UI-17, M09 contract §11.4): five modal Screens the engine shows over a
 * browser Game while its realtime connection is not usable, each closing itself when its condition
 * ends.
 *
 * | Kind              | Shown                                                    | Buttons             |
 * | ----------------- | -------------------------------------------------------- | ------------------- |
 * | `connecting`      | the first connection takes more than 750 ms              | none                |
 * | `reconnecting`    | the connection dropped after a Welcome                   | Retry now           |
 * | `roomFull`        | the engine's own join was refused with `full`            | Try again, New Room |
 * | `versionMismatch` | TAE8102, or TAE8123 (another engine release, M17 §4.4)   | Reload              |
 * | `kicked`          | TAE8106 (`kicked` or `replaced`)                         | Reconnect           |
 * | `waitingForPlayers` | M10: a Level change runs, until `LevelStart`           | none                |
 *
 * The engine's Screens are named `engine.net.<kind>` (the `engine.` namespace is the only one whose
 * Screen names may have two dots). Every text comes from the engine String Tables
 * (`engine.net.*`). A Game replaces a Screen by kind (`multiplayer.screens`), receiving
 * {@link ConnectionScreenProps}, or turns all off with `screens: false`. Screen changes are applied
 * in a microtask, so they never happen inside a Tick phase (TAE9408). The engine's own Screens live
 * in `connection_screen_views.ts`, loaded by `import()` once the Room leaves `offline` (M16 §2.3).
 *
 * Internal module.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import type { ScreenDefinition, ScreenHandle, UiRuntime } from "@toyart/ui";
import type { ConnectionState, RealtimeGameRoom } from "./game_room.ts";

/** What the controller needs of `game.room` (the {@link RealtimeGameRoom} of the Game). */
export type ConnectionScreensRoom = Pick<
  RealtimeGameRoom,
  | "status"
  | "info"
  | "attempt"
  | "nextAttemptInMs"
  | "connectionState"
  | "onChange"
  | "reconnect"
  | "retryJoin"
  | "newRoom"
>;
import type {
  ConnectionScreenActions,
  ConnectionScreenKind,
  ConnectionScreenProps,
  EngineVersions,
  MultiplayerOptions,
} from "./realtime_options.ts";
import { ENGINE_VERSION } from "../engine_version.g.ts";

const log = getLogger("engine");

/** The `connecting` Screen waits this long before it shows (TUNED, §11.4). */
export const CONNECTING_SCREEN_DELAY_MS = 750;

/** TAE8102 (protocol) or TAE8123 (engine release, M17 §4.4): the `versionMismatch` Screen. */
function isVersionMismatch(code: string | null): boolean {
  return code === "TAE8102" || code === "TAE8123";
}

/**
 * The client's and the server's engine versions the `versionMismatch` Screen shows after TAE8123
 * (M17 §4.4); null for any other state.
 */
export function engineVersionsOf(state: ConnectionState): EngineVersions | null {
  if (state.lastErrorCode !== "TAE8123" || state.serverEngineVersion === null) return null;
  return { client: ENGINE_VERSION, server: state.serverEngineVersion };
}

/**
 * Which Screen a connection state needs (§11.4), or null for none. `connectingForMs` is how long
 * the first connection has been "connecting".
 */
export function connectionScreenKind(
  state: ConnectionState,
  connectingForMs: number,
): ConnectionScreenKind | null {
  if (state.status === "offline") return null;
  if (state.status === "closed" && isVersionMismatch(state.lastErrorCode)) return "versionMismatch";
  if (state.status === "closed" && state.lastErrorCode === "TAE8106") return "kicked";
  if (state.roomFull && state.status === "connected") return "roomFull";
  if (state.status === "reconnecting" && state.everWelcomed) return "reconnecting";
  if (
    state.status === "connecting" && !state.everWelcomed &&
    connectingForMs >= CONNECTING_SCREEN_DELAY_MS
  ) {
    return "connecting";
  }
  if (state.status === "connected" && state.levelChanging) return "waitingForPlayers";
  return null;
}

/** The engine's connection Screen definitions by kind (`connection_screen_views.ts`). */
export type EngineConnectionScreens = Readonly<
  Record<ConnectionScreenKind, ScreenDefinition<ConnectionScreenProps>>
>;

/**
 * Loads the engine's connection Screens: a chunk of its own (M16 §2.3), since most sessions never
 * show one. The controller starts the load as soon as the Room leaves `offline`.
 */
function loadEngineConnectionScreens(): Promise<EngineConnectionScreens> {
  return import("./connection_screen_views.ts").then((views) => views.ENGINE_CONNECTION_SCREENS);
}

/** Timers and the clock the controller uses (tests pass fakes). */
export interface ConnectionScreenClock {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const DEFAULT_CLOCK: ConnectionScreenClock = {
  now: () => performance.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as number),
};

/** The installed controller. */
export interface ConnectionScreens {
  /** The kind on screen, or null. */
  readonly current: ConnectionScreenKind | null;
  /** Stops watching and closes the open Screen. */
  dispose(): void;
}

/**
 * Shows the right connection Screen for `room` on `ui.screens` until disposed. `screens` is
 * `multiplayer.screens` (Game replacements by kind; false never calls this). `reload` defaults
 * to `location.reload()`.
 */
export function installConnectionScreens(
  ui: Pick<UiRuntime, "screens">,
  room: ConnectionScreensRoom,
  screens: Exclude<MultiplayerOptions["screens"], false>,
  options: {
    readonly clock?: ConnectionScreenClock;
    readonly reload?: () => void;
    /** Loads the engine Screens (tests pass a resolved promise). */
    readonly loadScreens?: () => Promise<EngineConnectionScreens>;
  } = {},
): ConnectionScreens {
  const clock = options.clock ?? DEFAULT_CLOCK;
  const loadScreens = options.loadScreens ?? loadEngineConnectionScreens;
  let engineScreens: EngineConnectionScreens | null = null;
  let loading: Promise<EngineConnectionScreens> | null = null;
  const reload = options.reload ??
    (() => (globalThis as { location?: { reload(): void } }).location?.reload());
  let current: ConnectionScreenKind | null = null;
  let handle: ScreenHandle | null = null;
  let connectingSince: number | null = null;
  let timer: unknown = null;
  let scheduled = false;
  let disposed = false;

  const actions: ConnectionScreenActions = {
    retryNow: () => room.reconnect(),
    tryAgain: () => room.retryJoin(),
    newRoom: () => room.newRoom(),
    reload,
    reconnect: () => room.reconnect(),
  };
  // The props' room: live getters, so a Screen's message reads the current attempt and delay.
  const propsRoom = {
    get status() {
      return room.status;
    },
    get info() {
      return room.info;
    },
    get attempt() {
      return room.attempt;
    },
    get nextAttemptInMs() {
      return room.nextAttemptInMs;
    },
  };

  const push = (
    kind: ConnectionScreenKind,
    definition: ScreenDefinition<ConnectionScreenProps>,
  ) => {
    const state = room.connectionState();
    handle = ui.screens.push(definition, {
      kind,
      room: propsRoom,
      reason: state.kickedReason,
      engineVersions: engineVersionsOf(state),
      actions,
    });
  };
  const ensureLoaded = (): Promise<EngineConnectionScreens> => {
    if (loading === null) {
      const attempt = loadScreens().then((loaded) => (engineScreens = loaded));
      loading = attempt;
      // A failed chunk fetch is not kept: the next Screen that is due tries the import again.
      attempt.catch(() => {
        if (loading === attempt) loading = null;
      });
    }
    return loading;
  };
  const showEngineScreen = (kind: ConnectionScreenKind) => {
    if (engineScreens !== null) return push(kind, engineScreens[kind]);
    ensureLoaded().then((loaded) => {
      if (!disposed && current === kind && handle === null) push(kind, loaded[kind]);
    }).catch((error) => log.error(`connection Screens did not load: ${String(error)}`));
  };

  const update = () => {
    scheduled = false;
    if (disposed) return;
    const state = room.connectionState();
    // Load the engine Screens before the first one is due; a failure is logged when one is needed.
    if (state.status !== "offline") ensureLoaded().catch(() => {});
    const firstConnecting = state.status === "connecting" && !state.everWelcomed;
    if (!firstConnecting) connectingSince = null;
    else if (connectingSince === null) {
      connectingSince = clock.now();
      timer = clock.setTimeout(() => {
        timer = null;
        schedule();
      }, CONNECTING_SCREEN_DELAY_MS);
    }
    const kind = connectionScreenKind(
      state,
      connectingSince === null ? 0 : clock.now() - connectingSince,
    );
    if (kind === current) return;
    handle?.close();
    handle = null;
    current = kind;
    if (kind === null) return;
    const replacement = screens?.[kind];
    if (replacement !== undefined) push(kind, replacement);
    else showEngineScreen(kind);
  };
  const schedule = () => {
    if (scheduled || disposed) return;
    scheduled = true;
    queueMicrotask(update);
  };
  const stop = room.onChange(schedule);
  schedule();

  return {
    get current() {
      return current;
    },
    dispose() {
      disposed = true;
      stop();
      if (timer !== null) clock.clearTimeout(timer);
      handle?.close();
      handle = null;
      current = null;
    },
  };
}
