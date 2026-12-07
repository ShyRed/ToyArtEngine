/**
 * The engine's own connection Screens (UI-17, M09 contract §11.4): `engine.net.<kind>`, modal, no
 * Tick hold, not dismissible, every text from the engine String Tables (`engine.net.*`). A chunk of
 * its own (M16 §2.3): `connection_screens.ts` loads it by `import()` once the Room leaves `offline`.
 *
 * Internal module.
 *
 * @module
 */

import { defineScreen, type ScreenDefinition, type ScreenHost, type UiElement } from "@toyart/ui";
import type {
  ConnectionScreenActions,
  ConnectionScreenKind,
  ConnectionScreenProps,
} from "./realtime_options.ts";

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
  /** A body text: the key and, for a live message, its argument selectors; undefined for none. */
  readonly body?: (props: ConnectionScreenProps) => {
    readonly key: string;
    readonly args?: Record<string, () => number | string>;
  } | undefined;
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
    // M17 §4.4: after TAE8123 both engine versions; a protocol mismatch (TAE8102) has no body.
    body: ({ engineVersions }) =>
      engineVersions === null ? undefined : {
        key: "engine.net.versionMismatch.versions",
        args: { client: () => engineVersions.client, server: () => engineVersions.server },
      },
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
