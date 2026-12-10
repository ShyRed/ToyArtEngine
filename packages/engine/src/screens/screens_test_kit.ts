/**
 * The harness of the default Screen tests (tests only): a headless Game on the UI test document
 * with the default Screens installed over a fake `game.room`, a fake `game.net.auth`, fake Local
 * Players and fake interval timers.
 *
 * @module
 */

import { setLogLevel } from "@toyart/core";
import type { LocalPlayerSlot } from "@toyart/input";
import type { AccountInfo, NetAuth, RoomInfo } from "@toyart/net";
import { FakeUiDocument, type FakeUiElement } from "../../../ui/src/testing/fake_dom.ts";
import { createGame } from "../create_game.ts";
import type { HeadlessGame } from "../game.ts";
import type { GameRoom } from "../net/game_room.ts";
import {
  type DefaultScreens,
  type DefaultScreensOptions,
  installDefaultScreensWith,
} from "./default_screens.ts";
import type { DefaultScreensHost, DefaultScreensRoom, ScreenTimers } from "./screen_context.ts";

setLogLevel("physics", "error");
setLogLevel("core", "error");

/** A Room the fake `game.room` answers with. */
export function roomInfo(roomId: string, players = 1): RoomInfo {
  return {
    roomId,
    joinCode: `CODE${roomId}`,
    level: "level.yard",
    players,
    maxPlayers: 4,
    isPrivate: false,
    openWorld: false,
  };
}

/** A fake `game.room`: records calls, answers with `rooms` and fails while `failing` is set. */
export class FakeRoom implements DefaultScreensRoom {
  status: DefaultScreensRoom["status"] = "offline";
  info: RoomInfo | null = null;
  rooms: RoomInfo[] = [];
  failing = false;
  /** Every call as `method:argument JSON`. */
  readonly calls: string[] = [];
  readonly #listeners = new Set<(room: GameRoom) => void>();

  #answer<T>(call: string, value: T): Promise<T> {
    this.calls.push(call);
    return this.failing ? Promise.reject(new Error("fake failure")) : Promise.resolve(value);
  }
  list(): Promise<readonly RoomInfo[]> {
    return this.#answer("list", [...this.rooms]);
  }
  create(options?: { readonly isPrivate?: boolean }): Promise<RoomInfo> {
    return this.#answer(`create:${JSON.stringify(options ?? {})}`, roomInfo("new"));
  }
  join(target: { readonly joinCode: string } | { readonly roomId: string }): Promise<RoomInfo> {
    return this.#answer(`join:${JSON.stringify(target)}`, roomInfo("joined"));
  }
  quickJoin(): Promise<RoomInfo> {
    return this.#answer("quickJoin", roomInfo("quick"));
  }
  leave(): Promise<void> {
    return this.#answer("leave", undefined);
  }
  onChange(listener: (room: GameRoom) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  /** Sets the status and notifies the listeners. */
  setStatus(status: DefaultScreensRoom["status"]): void {
    this.status = status;
    for (const listener of this.#listeners) listener(this as unknown as GameRoom);
  }
}

/** A fake `game.net.auth`: records calls and signs in as the Account each call names. */
export class FakeAuth implements NetAuth {
  account: AccountInfo | null = null;
  version = 0;
  failing = false;
  /** Every call as `method:credentials JSON`. */
  readonly calls: string[] = [];

  #signIn(call: string, account: AccountInfo | null): Promise<never> {
    this.calls.push(call);
    if (this.failing) return Promise.reject(new Error("fake failure"));
    this.account = account;
    this.version++;
    return Promise.resolve(account as never);
  }
  restore(): Promise<AccountInfo | null> {
    return Promise.resolve(this.account);
  }
  guest(): Promise<AccountInfo> {
    return this.#signIn("guest", { id: "g", displayName: "Guest 7", guest: true } as AccountInfo);
  }
  register(credentials: { readonly username: string; readonly password: string }) {
    return this.#signIn(`register:${JSON.stringify(credentials)}`, named(credentials.username));
  }
  login(credentials: { readonly username: string; readonly password: string }) {
    return this.#signIn(`login:${JSON.stringify(credentials)}`, named(credentials.username));
  }
  upgrade(credentials: { readonly username: string; readonly password: string }) {
    return this.#signIn(`upgrade:${JSON.stringify(credentials)}`, named(credentials.username));
  }
  logout(): Promise<void> {
    return this.#signIn("logout", null);
  }
  onChange(): () => void {
    return () => {};
  }
}

/** A registered Account named `name`. */
function named(name: string): AccountInfo {
  return { id: name, displayName: name, guest: false } as AccountInfo;
}

/** Fake interval timers: `tick()` runs every running interval once. */
export class FakeTimers implements ScreenTimers {
  readonly #running = new Map<number, () => void>();
  #next = 1;
  setInterval(run: () => void): number {
    const id = this.#next++;
    this.#running.set(id, run);
    return id;
  }
  clearInterval(id: number): void {
    this.#running.delete(id);
  }
  /** Number of running intervals. */
  get running(): number {
    return this.#running.size;
  }
  /** Runs every running interval once. */
  tick(): void {
    for (const run of [...this.#running.values()]) run();
  }
}

/** Options of {@link createScreensTest}. */
export interface ScreensTestOptions extends DefaultScreensOptions {
  /** Default true: a fake net client exists. */
  readonly net?: boolean;
  /**
   * A started Game on `document` to use (default: a new headless Game); its Local Players answer
   * `localPlayers.player`, and `leave` is recorded, then forwarded.
   */
  readonly game?: { readonly game: HeadlessGame; readonly document: FakeUiDocument };
  /** A fake renderer (M22: the title backdrop's View Override and Quality). */
  readonly renderer?: DefaultScreensHost["renderer"];
  /** A fake `game.frameRate` (M22: the still title backdrop). */
  readonly frameRate?: DefaultScreensHost["frameRate"];
  /** The fake Room's status when the Screens install (default "offline"). */
  readonly roomStatus?: DefaultScreensRoom["status"];
}

/** The default Screens under test. */
export interface ScreensTest extends Disposable {
  readonly game: HeadlessGame;
  readonly document: FakeUiDocument;
  readonly room: FakeRoom;
  readonly auth: FakeAuth;
  readonly timers: FakeTimers;
  readonly screens: DefaultScreens;
  /** Slots `localPlayers.leave` was called with. */
  readonly left: LocalPlayerSlot[];
  /** The root of the open Screen `name` (throws when it is not open). */
  root(name: string): FakeUiElement;
  /** Clicks the element `selector` matches inside the Screen `name`, then runs a Frame. */
  click(name: string, selector: string): void;
  /** Runs Frames. */
  frame(count?: number): void;
  /** Lets pending promises settle, then runs a Frame. */
  settle(): Promise<void>;
  /** The keys of the toasts shown. */
  toasts(): string[];
}

/** Starts the harness (dispose it at the end). */
export function createScreensTest(options: ScreensTestOptions = {}): ScreensTest {
  const document = options.game?.document ?? new FakeUiDocument();
  const game = options.game?.game ?? createGame({ headless: true, ui: { document } });
  const room = new FakeRoom();
  room.status = options.roomStatus ?? "offline";
  const auth = new FakeAuth();
  const timers = new FakeTimers();
  const left: LocalPlayerSlot[] = [];
  const screens = installDefaultScreensWith({
    world: game.world,
    ui: game.ui,
    settings: game.settings,
    input: game.input,
    room,
    net: options.net === false ? null : { auth },
    localPlayers: {
      player: (slot) => game.localPlayers.player(slot),
      leave(slot) {
        left.push(slot);
        game.localPlayers.leave(slot);
      },
    },
    timers,
    renderer: options.renderer,
    frameRate: options.frameRate,
  }, options);
  game.step(1);

  const root = (name: string) => {
    const found = document.querySelectorAll(`[data-toy-screen="${name}"]`)[0];
    if (found === undefined) throw new Error(`Screen ${name} is not open`);
    return found;
  };
  const frame = (count = 1) => game.step(count);
  return {
    game,
    document,
    room,
    auth,
    timers,
    screens,
    left,
    root,
    click(name, selector) {
      const target = root(name).querySelector(selector);
      if (target === null) throw new Error(`nothing matches ${selector} in ${name}`);
      target.click();
      frame();
    },
    frame,
    async settle() {
      await new Promise((resolve) => setTimeout(resolve, 0));
      frame();
    },
    toasts: () =>
      document.querySelectorAll("[data-toy-toast] [data-toy-text]").map((text) =>
        text.getAttribute("data-toy-text") ?? ""
      ),
    [Symbol.dispose]() {
      screens.dispose();
      game.stop();
    },
  };
}
