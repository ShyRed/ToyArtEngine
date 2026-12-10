/**
 * What the default Screens read and how they find it (M16 contract §17.1): one
 * {@link DefaultScreensHost} per World, registered by `installDefaultScreens`, with the Game's ui,
 * settings, input, Room, net client and Local Players. A default Screen a Game pushes itself
 * without installing them reads the same members from the Game handle (`linkedGame`).
 *
 * Internal module; tests register fake hosts (a fake `game.room` or `game.net.auth`) through
 * `installDefaultScreensWith`.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { Input, LocalPlayers, LocalPlayerSlot } from "@toyart/input";
import type { NetAuth } from "@toyart/net";
import type { Renderer } from "@toyart/render";
import type { ScreenDefinition, ScreenHandle, UiElement, UiRuntime } from "@toyart/ui";
import { linkedGame } from "../game_link.ts";
import type { GameRoom } from "../net/game_room.ts";
import { addOptInStrings } from "../opt_in_strings.ts";
import type { FrameRateControl } from "../frame_rate/frame_rate_controller.ts";
import type { PlatformService } from "../platform/platform_service.ts";
import type { SettingsStore } from "../settings/settings_store.ts";
import type { DefaultScreenName } from "./default_screens.ts";
import type { TitleBackdropMode } from "./title_backdrop.ts";

/**
 * The renderer members the default Screens read: the Quality for the settings Screen and, since
 * M22 (§13.2), the View Override and render clock for the title backdrop.
 */
export type DefaultScreensRenderer =
  & Pick<Renderer, "quality" | "autoQuality">
  & Partial<Pick<Renderer, "currentView" | "setViewOverride" | "time">>;

/** The `game.room` members the default Screens use. */
export type DefaultScreensRoom = Pick<
  GameRoom,
  "status" | "info" | "list" | "create" | "join" | "quickJoin" | "leave" | "onChange"
>;

/** Interval timers (real time); tests pass fakes. */
export interface ScreenTimers {
  setInterval(run: () => void, ms: number): number;
  clearInterval(id: number): void;
}

/** What the default Screens read from the Game. */
export interface DefaultScreensHost {
  readonly world: World;
  readonly ui: UiRuntime;
  readonly settings: SettingsStore;
  /** Slot 0's Input: Bindings, rebinding capture and the Game's Binding Presets. */
  readonly input: Input;
  readonly room: DefaultScreensRoom;
  /** The Game server client's sign-in, or null without a net client. */
  readonly net: { readonly auth: NetAuth } | null;
  readonly localPlayers: Pick<LocalPlayers, "player" | "leave">;
  /** Browser Games: the Quality the settings Screen shows while the Player has not chosen one. */
  readonly renderer?: DefaultScreensRenderer;
  /** Since M22 (§13.2): `game.frameRate`, for the still title backdrop. */
  readonly frameRate?: Pick<FrameRateControl, "holdStill" | "requestFrame">;
  /** Since M18 (§14): fullscreen for the Graphics tab; absent: no Fullscreen row. */
  readonly platform?: Pick<PlatformService, "capabilities" | "fullscreen">;
  /** Default: `globalThis`. */
  readonly timers?: ScreenTimers;
}

/** The installed default Screens of one World. */
export interface ScreensContext {
  readonly host: DefaultScreensHost;
  /** The definition each installed default Screen pushes (a replacement where given). */
  readonly screens: Partial<Record<DefaultScreenName, ScreenDefinition<void>>>;
  /** The settings tabs shown, in order. */
  readonly settingsTabs: readonly SettingsTabName[];
  /** The main menu's title key, Play action and requested backdrop (default `live`). */
  readonly mainMenu: {
    readonly titleKey: string;
    readonly onPlay: () => void | Promise<void>;
    readonly backdrop?: TitleBackdropMode;
  };
  /** Handles of default Screens opened through the context (closed together after a join). */
  readonly opened: Set<ScreenHandle>;
}

/** One settings tab (the public `SettingsTab`). */
export type SettingsTabName = "graphics" | "audio" | "controls" | "accessibility" | "language";

/** Every settings tab, in Screen order. */
export const ALL_SETTINGS_TABS: readonly SettingsTabName[] = [
  "graphics",
  "audio",
  "controls",
  "accessibility",
  "language",
];

const contexts = new WeakMap<World, ScreensContext>();

/** Registers the default Screens of `context.host.world` (replacing earlier ones). */
export function registerScreensContext(context: ScreensContext): void {
  contexts.set(context.host.world, context);
}

/** Forgets the default Screens of `world` when `context` is still the registered one. */
export function unregisterScreensContext(context: ScreensContext): void {
  if (contexts.get(context.host.world) === context) contexts.delete(context.host.world);
}

/** The default Play: quick join when multiplayer is on and a net client exists, else nothing. */
export function defaultPlay(host: DefaultScreensHost): () => Promise<void> {
  return async () => {
    if (host.net !== null && host.room.status !== "offline") await host.room.quickJoin();
  };
}

/** The host of a Game handle (the members `installDefaultScreens` reads). */
export function hostOfGame(
  game: {
    readonly world: World;
    readonly ui: UiRuntime;
    readonly settings: SettingsStore;
    readonly input: Input;
    readonly room: DefaultScreensRoom;
    readonly net: { readonly auth: NetAuth } | null;
    readonly localPlayers: Pick<LocalPlayers, "player" | "leave">;
    readonly renderer?: DefaultScreensRenderer;
    readonly frameRate?: Pick<FrameRateControl, "holdStill" | "requestFrame">;
    readonly platform?: Pick<PlatformService, "capabilities" | "fullscreen">;
  },
): DefaultScreensHost {
  return {
    world: game.world,
    ui: game.ui,
    settings: game.settings,
    input: game.input,
    room: game.room,
    net: game.net,
    localPlayers: game.localPlayers,
    renderer: game.renderer,
    frameRate: game.frameRate,
    platform: game.platform,
  };
}

/**
 * The context of `world`: the installed default Screens, else a context over the linked Game
 * handle with no other default Screen to open (a Game pushed one Screen by itself). Throws when the
 * World has neither (a World without `createGame`).
 */
export function screensContextOf(world: World): ScreensContext {
  const installed = contexts.get(world);
  if (installed !== undefined) return installed;
  const game = linkedGame(world);
  if (game === null) throw new Error("default Screens need a Game created with createGame");
  const host = hostOfGame(game as Parameters<typeof hostOfGame>[0]);
  addOptInStrings(host.ui);
  return {
    host,
    screens: {},
    settingsTabs: ALL_SETTINGS_TABS,
    mainMenu: { titleKey: "game.title", onPlay: defaultPlay(host) },
    opened: new Set(),
  };
}

/** Pushes the default Screen `name` for `player` when it is installed; returns its handle or null. */
export function openDefaultScreen(
  context: ScreensContext,
  name: DefaultScreenName,
  player: LocalPlayerSlot,
): ScreenHandle | null {
  const screen = context.screens[name];
  if (screen === undefined) return null;
  const handle = context.host.ui.screens.push(screen, undefined, { player });
  context.opened.add(handle);
  void handle.closed.then(() => context.opened.delete(handle));
  return handle;
}

/** Closes every default Screen opened through the context (after a Room join). */
export function closeDefaultScreens(context: ScreensContext): void {
  for (const handle of [...context.opened]) handle.close();
}

/** A new `<tag class="className">` in the ui document (mount only runs with one). */
export function screenElement(ui: UiRuntime, tag: string, className: string): UiElement {
  const created = ui.document!.createElement(tag);
  if (className !== "") created.setAttribute("class", className);
  return created;
}

/** The Screen heading (`data-toy-screen-title`) with the text of `key`. */
export function screenTitle(ui: UiRuntime, key: string): UiElement {
  const title = screenElement(ui, "h2", "toy-heading");
  title.setAttribute("data-toy-screen-title", "");
  title.setAttribute("data-toy-text", key);
  return title;
}

/** A `<button type="button">` with the text of `key` that runs `press`. */
export function screenButton(
  ui: UiRuntime,
  key: string,
  press: () => void,
  className = "toy-button",
): UiElement {
  const button = screenElement(ui, "button", className);
  button.setAttribute("type", "button");
  button.setAttribute("data-toy-text", key);
  button.addEventListener("click", press);
  return button;
}

/** The text of a text input (the live property in browsers, else the attribute). */
export function inputText(element: UiElement): string {
  const live = (element as unknown as { value?: unknown }).value;
  if (typeof live === "string") return live;
  return element.getAttribute("value") ?? "";
}

/** A labelled text input (`<label class="toy-field">` holding its text and the input). */
export function labelledInput(
  ui: UiRuntime,
  key: string,
  type: "text" | "password",
  autocomplete: string,
): { readonly label: UiElement; readonly input: UiElement } {
  const label = screenElement(ui, "label", "toy-field");
  const text = screenElement(ui, "span", "toy-text");
  text.setAttribute("data-toy-text", key);
  const input = screenElement(ui, "input", "toy-input");
  input.setAttribute("type", type);
  input.setAttribute("autocomplete", autocomplete);
  label.append(text, input);
  return { label, input };
}

/** Shows `key` as a danger toast (a failed request). */
export function failureToast(ui: UiRuntime, key: string): void {
  ui.toasts.show({ key, kind: "danger" });
}
