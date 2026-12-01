/**
 * The M10 members of `game.room` over the realtime client (contract §13.1): the Game World id, the
 * host, the Level flow, the inventory, invite links, the built-in `ChangeLevel` and `SaveNow`,
 * ownership requests by EntityId and Entity messages.
 *
 * While the room is offline the members answer like `offlineRoomExtras()` (TAE8111). An Entity
 * that has no `netEntity` (not replicated, or not bound yet) cannot be owned or messaged: ownership
 * resolves false / rejects with TAE8111 naming the Entity; `sendEntityMessage` throws.
 *
 * Internal module.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import {
  ChangeLevel,
  type EntityMessageDescriptor,
  onEntityMessage,
  type RealtimeClient,
  realtimeErrors,
  SaveNow,
} from "@toyart/net";
import type { GameActions } from "./game_actions.ts";
import { inviteLinkOf, type InviteLocation } from "./invite_link.ts";
import { RealtimeInventoryView } from "./inventory_view.ts";
import {
  type GameRoomExtras,
  type InventoryView,
  type LevelFlowState,
  offlineRoomExtras,
} from "./room_extras.ts";

/** What {@link RealtimeRoomExtras} needs. */
export interface RealtimeRoomExtrasOptions {
  readonly client: RealtimeClient;
  /** False while `game.room` is offline. */
  readonly online: () => boolean;
  /** The Game's World once attached, else null. */
  readonly world: () => World | null;
  /** `game.actions` (built-in calls count as pending there). */
  readonly actions: GameActions;
  /** The page's origin and path for invite links (null outside a page). */
  readonly location: () => InviteLocation | null;
}

const IDLE_FLOW: LevelFlowState = Object.freeze({ phase: "idle", changeId: 0 });

/** `game.room`'s M10 members of a Game with a realtime client. */
export class RealtimeRoomExtras implements GameRoomExtras {
  readonly #options: RealtimeRoomExtrasOptions;
  readonly #offline = offlineRoomExtras();
  readonly #inventory: RealtimeInventoryView;
  /** Entity message handlers registered before the World was attached. */
  readonly #pendingHandlers: (() => void)[] = [];
  #lastFlow: LevelFlowState = IDLE_FLOW;

  constructor(options: RealtimeRoomExtrasOptions) {
    this.#options = options;
    this.#inventory = new RealtimeInventoryView(options.client, options.actions);
  }

  get worldId(): string | null {
    const room = this.#room();
    return room === null || room.worldId === "" ? null : room.worldId;
  }

  get hostPlayerId(): number | null {
    const room = this.#room();
    return room === null ? null : room.hostPlayerId;
  }

  get isHost(): boolean {
    const room = this.#room();
    return room !== null && room.hostPlayerId !== 0 && room.hostPlayerId === room.playerId;
  }

  get levelFlow(): LevelFlowState {
    if (!this.#options.online()) return IDLE_FLOW;
    const flow = this.#options.client.levelFlow;
    if (flow.phase !== this.#lastFlow.phase || flow.changeId !== this.#lastFlow.changeId) {
      this.#lastFlow = Object.freeze({ phase: flow.phase, changeId: flow.changeId });
    }
    return this.#lastFlow;
  }

  get inventory(): InventoryView {
    return this.#options.online() ? this.#inventory : this.#offline.inventory;
  }

  inviteLink(): string | null {
    const room = this.#room();
    return room === null ? null : inviteLinkOf(this.#options.location(), room.info.joinCode);
  }

  async changeLevel(level: string, reason: "change" | "restart" | "roundEnd" = "change") {
    if (!this.#options.online()) return await this.#offline.changeLevel(level, reason);
    await this.#options.actions.call(ChangeLevel, { level, reason });
  }

  async saveNow(): Promise<void> {
    if (!this.#options.online()) return await this.#offline.saveNow();
    await this.#options.actions.call(SaveNow, {});
  }

  async requestOwnership(entity: EntityId): Promise<boolean> {
    if (!this.#options.online()) return await this.#offline.requestOwnership(entity);
    const netId = this.#netIdOf(entity, "game.room.requestOwnership()");
    return (await this.#options.client.requestOwnership(netId)).granted;
  }

  async releaseOwnership(entity: EntityId): Promise<void> {
    if (!this.#options.online()) return await this.#offline.releaseOwnership(entity);
    const netId = this.#netIdOf(entity, "game.room.releaseOwnership()");
    await this.#options.client.releaseOwnership(netId);
  }

  sendEntityMessage<T>(entity: EntityId, message: EntityMessageDescriptor<T>, payload: T): void {
    if (!this.#options.online()) {
      this.#offline.sendEntityMessage(entity, message, payload);
      return;
    }
    const netId = this.#netIdOf(entity, `game.room.sendEntityMessage(${message.name})`);
    this.#options.client.sendEntityMessage(netId, message, payload);
  }

  onEntityMessage<T>(
    message: EntityMessageDescriptor<T>,
    handler: (world: World, entity: EntityId, payload: T, fromPlayerId: number) => void,
  ): () => void {
    const world = this.#options.world();
    if (world !== null) return onEntityMessage(world, message, handler);
    // Registered during createGame, before the World is attached: register on attach.
    let unsubscribe: (() => void) | null = null;
    let cancelled = false;
    const register = () => {
      const attached = this.#options.world();
      if (!cancelled && attached !== null) {
        unsubscribe = onEntityMessage(attached, message, handler);
      }
    };
    this.#pendingHandlers.push(register);
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }

  /** Registers the Entity message handlers that waited for the World (the glue's attach). */
  worldAttached(): void {
    for (const register of this.#pendingHandlers.splice(0)) register();
  }

  /** Stops listening to the client. */
  dispose(): void {
    this.#inventory.dispose();
  }

  #room() {
    return this.#options.online() ? this.#options.client.room : null;
  }

  /** The Entity's Net Id; TAE8111 when it is not a replicated Entity of the Room. */
  #netIdOf(entity: EntityId, site: string): number {
    const netId = this.#options.world()?.get(entity)?.netEntity?.netId;
    if (netId === undefined) {
      throw realtimeErrors.notConnected({
        site: `${site} of Entity ${entity}`,
        status: "not replicated (no netEntity: not networked, or not bound yet)",
      });
    }
    return netId;
  }
}
