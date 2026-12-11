/**
 * Engine wiring of realtime multiplayer (M09 contract §11): one realtime client per Game, the
 * replication Plugin ("net") over it, `game.room` and the connection Screens. The client is a
 * deferred one (M24 §5.2): its implementation (`@toyart/net/realtime`) loads in `begin()`, or
 * earlier when a join starts, so it is not part of a Game's eager chunks.
 *
 * `createRealtimeGlue` runs in `createGame` before the Simulation exists (Plugins are fixed then):
 * a Game with `multiplayer.mode` "auto" (the browser default) and a net client gets a realtime
 * client that stays idle, and the replication Plugin, whose Systems return at once until a Room is
 * joined (invariant 8). `game.start()` calls `begin()` once the first Level is loaded (§11.3).
 *
 * The engine's choices for the replication seams (§11.1): `findPlayerCharacter` is Local Player
 * slot 0's Character with a `transform` and `findLocalPlayerCharacter` that of a guest seat's slot
 * (M20 §11.5), `currentLevel` the Level key of `realtime_options.ts`, and
 * `applyCorrection` the physics `teleport` (keeping the velocity the Correction set).
 *
 * The URL fragment (§11.1, §12): `#join=CODE` names the Room a quick-joining Game joins first;
 * `#tab-guest` (dev and automation builds only) signs each tab in as its own non-persistent guest.
 *
 * Internal module.
 *
 * @module
 */

import {
  type EntityId,
  getLogger,
  type Plugin,
  type Quat,
  type Vec3,
  type World,
} from "@toyart/core";
import {
  createDeferredRealtimeClient,
  createReplicationPlugin,
  DEFAULT_REPLICATED,
  type DeferredRealtimeClient,
  type NetClient,
  type WebSocketFactory,
} from "@toyart/net";
import { teleport } from "@toyart/physics";
import type { GameOptionsBase, RealtimeClientSeams } from "../game_options.ts";
import { engineInfo } from "../package_info.ts";
import { localPlayerCharacter } from "../local_coop/local_player_characters.ts";
import type { LevelDefinition } from "@toyart/world";
import type { GameErrorStrings } from "./engine_strings.ts";
import { RealtimeGameRoom } from "./game_room.ts";
import { registerRoomContentQueue, type RoomContentQueue } from "../work/room_content_queue.ts";
import type { InviteLocation } from "./invite_link.ts";
import { EntityMessageHandlers } from "./entity_message_handlers.ts";
import { RealtimeGameActions } from "./realtime_actions.ts";
import { offlineRoomExtras } from "./room_extras.ts";
import { accessTokenTrackerOf, type RestoreOutcome } from "./net_glue.ts";
import { realtimeAccessToken } from "./realtime_token.ts";
import {
  createCurrentLevelKey,
  type ResolvedMultiplayer,
  resolveMultiplayer,
} from "./realtime_options.ts";

/** What the URL fragment asks of the net glue (§11.1, §12). */
export interface NetFragment {
  /** `#tab-guest`: sign in a tab-scoped guest instead of the cookie restore. */
  readonly tabGuest: boolean;
  /** `#join=CODE` (trimmed, upper case), or null. */
  readonly joinCode: string | null;
}

/**
 * Parses a URL fragment such as `#tab-guest&join=ab12`: `&`-separated parameters, `tab-guest`
 * without a value, `join=` with a Join Code. Unrelated parameters are ignored.
 */
export function parseNetFragment(hash: string): NetFragment {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const code = params.get("join")?.trim().toUpperCase() ?? "";
  return { tabGuest: params.has("tab-guest"), joinCode: code === "" ? null : code };
}

/**
 * The fragment the net glue honors (§11.1, §12): `#join=CODE` always, `#tab-guest` only when
 * `devAllowed` (dev and automation builds; a production build ignores it).
 */
export function effectiveNetFragment(hash: string, devAllowed: boolean): NetFragment {
  const fragment = parseNetFragment(hash);
  return fragment.tabGuest && !devAllowed ? { ...fragment, tabGuest: false } : fragment;
}

/** Options `createRealtimeGlue` reads besides the Game options. */
export interface RealtimeGlueSeams {
  /** The URL fragment (browser Games: `location.hash`). */
  readonly fragment?: NetFragment;
  /** Headless Games: `HeadlessGameOptions.net.webSocket`. */
  readonly webSocket?: WebSocketFactory;
  /** Headless Games: `HeadlessGameOptions.net.realtime` (M24 §6.2, a test seam). */
  readonly realtime?: RealtimeClientSeams;
  /** The code Levels of `createGame({ levels })` a Room Level key may name (M10 §11.2). */
  readonly levels?: Readonly<Record<string, LevelDefinition>>;
  /** The page's origin and path for invite links (browser Games; M10 §11.3). */
  readonly location?: () => InviteLocation | null;
  /** Removes `join=…` from the URL fragment after the engine's join used it (M10 §11.3). */
  readonly joinCodeUsed?: () => void;
}

/** One Game's realtime wiring. */
export class RealtimeGlue {
  readonly options: ResolvedMultiplayer;
  /** The realtime client; its implementation loads in begin() or on the first join (M24 §5.2). */
  readonly client: DeferredRealtimeClient;
  /** Plugin "net" (replication), appended to the Game's Plugins. */
  readonly plugin: Plugin;
  /** `game.room`. */
  readonly room: RealtimeGameRoom;
  /** `game.actions` (M10 §13.2). */
  readonly actions: RealtimeGameActions;
  readonly #entityMessages = new EntityMessageHandlers();
  readonly #currentLevel: (world: World) => string;
  readonly #seams: RealtimeGlueSeams;
  readonly #net: NetClient;
  #stopAuthority: () => void = () => {};
  /** M23 §3.3: the `room-content` Work Queue, registered in attach(). */
  #roomContent: RoomContentQueue | null = null;
  #stopRoomContent: () => void = () => {};
  #world: World | null = null;
  #begun = false;
  #disposed = false;

  /**
   * `maxCatchUpTicks` is the Game's Simulation option (undefined: the core default), which places
   * the Ticks of a catch-up Frame on the clock for interpolation.
   */
  constructor(
    options: ResolvedMultiplayer,
    net: NetClient,
    seams: RealtimeGlueSeams,
    maxCatchUpTicks?: number,
  ) {
    this.options = options;
    this.#net = net;
    const tracker = accessTokenTrackerOf(net);
    const clock = seams.realtime ?? {};
    this.client = createDeferredRealtimeClient({
      serverUrl: net.serverUrl,
      accessToken: tracker === undefined
        ? () => null
        : realtimeAccessToken(net, tracker, clock.now),
      encoding: options.encoding,
      webSocket: seams.webSocket,
      engineVersion: engineInfo.version,
      ...clock,
    });
    const currentLevel = createCurrentLevelKey();
    this.plugin = createReplicationPlugin({
      client: this.client,
      replicate: [...DEFAULT_REPLICATED, ...options.replicate],
      findPlayerCharacter,
      findLocalPlayerCharacter,
      currentLevel,
      playerPrefab: options.playerPrefab,
      spawnRemote: options.spawnRemote,
      remoteStrip: options.remoteStrip,
      networkedStrip: options.networkedStrip,
      applyCorrection,
      interpolationDelayMs: options.interpolationDelayMs,
      extrapolationLimitMs: options.extrapolationLimitMs,
      maxCatchUpTicks,
    });
    this.room = new RealtimeGameRoom({
      client: this.client,
      join: options.join,
      joinCode: seams.fragment?.joinCode ?? null,
      currentLevel: () => (this.#world === null ? "" : currentLevel(this.#world)),
      joinCodeUsed: seams.joinCodeUsed,
    });
    // M10 §13.2: game.actions. The M10 members of game.room and the Level flow load in begin()
    // (realtime_authority.ts); until then only onEntityMessage works (it waits for the World).
    this.actions = new RealtimeGameActions({
      client: this.client,
      online: () => this.room.status !== "offline",
      strings: () => this.#strings(),
    });
    const handlers = this.#entityMessages;
    this.room.setExtras({
      ...offlineRoomExtras(),
      onEntityMessage: (message, handler) => handlers.register(message, handler),
    });
    this.#currentLevel = currentLevel;
    this.#seams = seams;
  }

  /** Binds the glue to its Game's World (createGame, once the Simulation exists). */
  attach(world: World): void {
    this.#world = world;
    glues.set(world, this);
    this.#entityMessages.attach(world);
    this.#attachRoomContent(world);
  }

  /**
   * M23 §3.3: registers the `room-content` queue and feeds it the join events: the room's own
   * joins (`RealtimeGameRoom`), and a server-driven Level change, pending from `LevelChange` until
   * the first Snapshot after `LevelStart`. `LevelStart` starts a wait of its own too, so a Player
   * who joined during a Level change (no `LevelChange` of its own) waits for the new Level and the
   * waiting phase's Snapshots never count: the queue counts from the `LevelStart` the `net.receive`
   * System processes.
   */
  #attachRoomContent(world: World): void {
    const { queue, unregister } = registerRoomContentQueue(world);
    this.#roomContent = queue;
    this.room.setContentQueue(queue);
    const client = this.client;
    const stops = [
      client.on("LevelChange", () => queue.joinStarted()),
      client.on("LevelStart", () => queue.joinStarted()),
    ];
    this.#stopRoomContent = () => {
      for (const stop of stops) stop();
      unregister();
    };
  }

  /** Loads and installs the M10 members of `game.room` and the Level flow (before connecting). */
  async #loadAuthority(): Promise<void> {
    try {
      const { installRealtimeAuthority } = await import("./realtime_authority.ts");
      if (this.#disposed) return;
      const handlers = this.#entityMessages;
      this.#stopAuthority = installRealtimeAuthority({
        client: this.client,
        room: this.room,
        actions: this.actions,
        world: () => this.#world,
        currentLevel: this.#currentLevel,
        levels: this.#seams.levels,
        location: this.#seams.location ?? (() => null),
        onEntityMessage: (message, handler) => handlers.register(message, handler),
      });
    } catch (error) {
      getLogger("net").error(
        `The M10 realtime wiring did not load: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /** The ui String Tables, or null without the ui Plugin. */
  #strings(): GameErrorStrings | null {
    const world = this.#world;
    if (world === null) return null;
    if (!world.registry.resources().some((resource) => resource.name === "ui")) return null;
    return world.resource("ui").localization;
  }

  /** §11.3 step 1, after `game.start()`; once. */
  begin(outcome: Promise<RestoreOutcome>): void {
    if (this.#begun) return;
    this.#begun = true;
    // M23 §3.3: an auto-joining Game is joining from here; begin() ends it if no join follows.
    if (this.options.join === "quick") this.#roomContent?.joinStarted();
    // M24 §5.2: the realtime client's implementation loads alongside the M10 wiring.
    const client = this.client.load().catch((error: unknown) => {
      getLogger("net").error(
        `The realtime client did not load: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    });
    void Promise.all([this.#loadAuthority(), client]).then(() => {
      if (!this.#disposed) void this.room.begin(this.#net, outcome);
    });
  }

  /** Closes the connection and forgets the World (game.stop()). */
  dispose(): void {
    this.#disposed = true;
    this.#stopAuthority();
    this.#stopRoomContent();
    this.room.dispose();
    if (this.#world !== null) glues.delete(this.#world);
    this.#world = null;
  }
}

/**
 * The realtime wiring of a Game, or null when it has none: `multiplayer.mode` "off" (the headless
 * default), or no net client (`account.enabled` false, no page origin).
 */
export function createRealtimeGlue(
  options: GameOptionsBase,
  kind: "browser" | "headless",
  net: NetClient | null,
  seams: RealtimeGlueSeams = {},
): RealtimeGlue | null {
  const resolved = resolveMultiplayer(options.project?.multiplayer, options.multiplayer, kind);
  if (resolved.mode === "off" || net === null) return null;
  return new RealtimeGlue(resolved, net, seams, options.maxCatchUpTicks);
}

const glues = new WeakMap<World, RealtimeGlue>();

/** The realtime wiring of `world`'s Game, or undefined without one. */
export function realtimeGlueOf(world: World): RealtimeGlue | undefined {
  return glues.get(world);
}

/** §11.1 (M20 §9.1): Local Player slot 0's Player Character when it has a `transform`, or null. */
export function findPlayerCharacter(world: World): EntityId | null {
  return findLocalPlayerCharacter(world, 0);
}

/** M20 §11.5: Local Player `slot`'s Player Character when it has a `transform`, or null. */
export function findLocalPlayerCharacter(world: World, slot: number): EntityId | null {
  const id = localPlayerCharacter(world, slot);
  return id !== null && world.get(id)?.transform !== undefined ? id : null;
}

/** §11.1: Corrections move the owned Entity through the physics teleport, keeping its velocity. */
function applyCorrection(world: World, entity: EntityId, position: Vec3, rotation: Quat): void {
  teleport(world, entity, position, { rotation, keepVelocity: true });
}
