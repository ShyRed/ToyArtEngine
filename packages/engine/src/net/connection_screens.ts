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
 * | `versionMismatch` | TAE8102                                                  | Reload              |
 * | `kicked`          | TAE8106 (`kicked` or `replaced`)                         | Reconnect           |
 * | `waitingForPlayers` | M10: a Level change runs, until `LevelStart`           | none                |
 *
 * The engine's Screens are named `engine.net.<kind>` (the `engine.` namespace is the only one whose
 * Screen names may have two dots). Every text comes from the engine String Tables
 * (`engine.net.*`). A Game replaces a Screen by kind (`multiplayer.screens`), receiving
 * {@link ConnectionScreenProps}, or turns all off with `screens: false`. Screen changes are applied
 * in a microtask, so they never happen inside a Tick phase (TAE9408).
 *
 * Internal module.
 *
 * @module
 */

import {
  defineScreen,
  type ScreenDefinition,
  type ScreenHandle,
  type ScreenHost,
  type UiElement,
  type UiRuntime,
} from "@toyart/ui";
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
  MultiplayerOptions,
} from "./realtime_options.ts";

/** The `connecting` Screen waits this long before it shows (TUNED, §11.4). */
export const CONNECTING_SCREEN_DELAY_MS = 750;

/**
 * Which Screen a connection state needs (§11.4), or null for none. `connectingForMs` is how long
 * the first connection has been "connecting".
 */
export function connectionScreenKind(
  state: ConnectionState,
  connectingForMs: number,
): ConnectionScreenKind | null {
  if (state.status === "offline") return null;
  if (state.status === "closed" && state.lastErrorCode === "TAE8102") return "versionMismatch";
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

/** A button of an engine connection Screen. */
interface ScreenButton {
  readonly id: string;
  readonly labelKey: string;
  readonly kind: "primary" | "secondary";
  readonly run: (actions: ConnectionScreenActions) => void;
}

/** One engine Screen's content: title key, body (key or a live message) and buttons. */
interface ScreenContent {
  readonly titleKey: string;
  /** A body text: the key and, for a live message, its argument selectors. */
  readonly body?: (props: ConnectionScreenProps) => {
    readonly key: string;
    readonly args?: Record<string, () => number | string>;
  };
  readonly buttons: readonly ScreenButton[];
}

const CONTENT: Readonly<Record<ConnectionScreenKind, ScreenContent>> = {
  connecting: { titleKey: "engine.net.connecting.title", buttons: [] },
  waitingForPlayers: {
    titleKey: "engine.net.waitingForPlayers.title",
    body: () => ({ key: "engine.net.waitingForPlayers.body" }),
    buttons: [],
  },
  reconnecting: {
    titleKey: "engine.net.reconnecting.title",
    body: ({ room }) => ({
      key: "engine.net.reconnecting.body",
      args: {
        attempt: () => room.attempt,
        seconds: () => Math.ceil((room.nextAttemptInMs ?? 0) / 1000),
      },
    }),
    buttons: [{
      id: "retryNow",
      labelKey: "engine.net.reconnecting.retryNow",
      kind: "primary",
      run: (actions) => actions.retryNow(),
    }],
  },
  roomFull: {
    titleKey: "engine.net.roomFull.title",
    buttons: [
      {
        id: "tryAgain",
        labelKey: "engine.net.roomFull.tryAgain",
        kind: "primary",
        run: (actions) => actions.tryAgain(),
      },
      {
        id: "newRoom",
        labelKey: "engine.net.roomFull.newRoom",
        kind: "secondary",
        run: (actions) => actions.newRoom(),
      },
    ],
  },
  versionMismatch: {
    titleKey: "engine.net.versionMismatch.title",
    buttons: [{
      id: "reload",
      labelKey: "engine.net.versionMismatch.reload",
      kind: "primary",
      run: (actions) => actions.reload(),
    }],
  },
  kicked: {
    titleKey: "engine.net.kicked.title",
    body: ({ reason }) => ({
      key: reason === "replaced" ? "engine.net.kicked.replaced" : "engine.net.kicked.kicked",
    }),
    buttons: [{
      id: "reconnect",
      labelKey: "engine.net.kicked.reconnect",
      kind: "primary",
      run: (actions) => actions.reconnect(),
    }],
  },
};

/** Builds one engine Screen's content into its root. */
function mountContent(host: ScreenHost<ConnectionScreenProps>, content: ScreenContent): void {
  const document = host.ui.document!;
  const element = (tag: string, className: string): UiElement => {
    const created = document.createElement(tag);
    created.setAttribute("class", className);
    return created;
  };
  const title = element("h2", "toy-heading");
  title.setAttribute("data-toy-screen-title", "");
  title.setAttribute("data-toy-text", content.titleKey);
  host.element.append(title);
  const body = content.body?.(host.props);
  if (body !== undefined) {
    const paragraph = element("p", "toy-text");
    if (body.args === undefined) paragraph.setAttribute("data-toy-text", body.key);
    else host.ui.message(paragraph, body.key, body.args);
    host.element.append(paragraph);
  }
  if (content.buttons.length === 0) return;
  const list = element("ul", "toy-list toy-dialog__actions");
  list.setAttribute("role", "list");
  content.buttons.forEach((button, index) => {
    const node = element("button", `toy-button toy-button--${button.kind}`);
    node.setAttribute("type", "button");
    node.setAttribute("data-toy-action", button.id);
    node.setAttribute("tabindex", index === 0 ? "0" : "-1");
    node.setAttribute("data-toy-text", button.labelKey);
    node.addEventListener("click", () => button.run(host.props.actions));
    const item = element("li", "");
    item.append(node);
    list.append(item);
  });
  host.element.append(list);
  host.focusGroup(list, { orientation: "horizontal" });
}

/** The engine's Screen of one kind (`engine.net.<kind>`, modal, no Tick hold, not dismissible). */
function engineScreen(kind: ConnectionScreenKind): ScreenDefinition<ConnectionScreenProps> {
  return defineScreen<ConnectionScreenProps>({
    name: `engine.net.${kind}`,
    doc: `The engine's "${kind}" connection Screen (M09 §11.4).`,
    holdTicks: false,
    modal: true,
    dismissible: false,
    mount(host: ScreenHost<ConnectionScreenProps>) {
      host.element.classList.add("toy-dialog");
      mountContent(host, CONTENT[kind]);
    },
  });
}

/** The engine Screens by kind. */
export const ENGINE_CONNECTION_SCREENS: Readonly<
  Record<ConnectionScreenKind, ScreenDefinition<ConnectionScreenProps>>
> = Object.freeze({
  connecting: engineScreen("connecting"),
  reconnecting: engineScreen("reconnecting"),
  roomFull: engineScreen("roomFull"),
  versionMismatch: engineScreen("versionMismatch"),
  kicked: engineScreen("kicked"),
  waitingForPlayers: engineScreen("waitingForPlayers"),
});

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
  options: { readonly clock?: ConnectionScreenClock; readonly reload?: () => void } = {},
): ConnectionScreens {
  const clock = options.clock ?? DEFAULT_CLOCK;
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

  const update = () => {
    scheduled = false;
    if (disposed) return;
    const state = room.connectionState();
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
    const definition = screens?.[kind] ?? ENGINE_CONNECTION_SCREENS[kind];
    handle = ui.screens.push(definition, {
      kind,
      room: propsRoom,
      reason: state.kickedReason,
      actions,
    });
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
