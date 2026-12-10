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

import { type EntityId, getLogger, type World } from "@toyart/core";
import {
  ChangeLevel,
  type EntityMessageDescriptor,
  type RealtimeClient,
  realtimeErrors,
  SaveNow,
} from "@toyart/net";
import type {} from "../player_input.ts";
import type { GameActions } from "./game_actions.ts";
import { inviteLinkOf, type InviteLocation } from "./invite_link.ts";
import { RealtimeInventoryView } from "./inventory_view.ts";
import {
  type GameRoomExtras,
  type InventoryView,
  type LevelFlowState,
  type LocalPlayerOptions,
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
  /** Registers an Entity message handler (the glue's, which waits for the World). */
  readonly onEntityMessage: GameRoomExtras["onEntityMessage"];
}

const IDLE_FLOW: LevelFlowState = /* @__PURE__ */ Object.freeze({ phase: "idle", changeId: 0 });

/** `game.room`'s M10 members of a Game with a realtime client. */
export class RealtimeRoomExtras implements GameRoomExtras {
  readonly #log = getLogger("net");
  readonly #options: RealtimeRoomExtrasOptions;
  readonly #offline = offlineRoomExtras();
  readonly #inventory: RealtimeInventoryView;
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

  async requestOwnership(entity: EntityId, options?: LocalPlayerOptions): Promise<boolean> {
    if (!this.#options.online()) return await this.#offline.requestOwnership(entity);
    const netId = this.#netIdOf(entity, "game.room.requestOwnership()");
    const player = { player: this.#actingSlot(entity, options) };
    return (await this.#options.client.requestOwnership(netId, player)).granted;
  }

  async releaseOwnership(entity: EntityId, options?: LocalPlayerOptions): Promise<void> {
    if (!this.#options.online()) return await this.#offline.releaseOwnership(entity);
    const netId = this.#netIdOf(entity, "game.room.releaseOwnership()");
    const client = this.#options.client;
    const player = options?.player ?? this.#ownerSlot(netId) ?? this.#actingSlot(entity, options);
    const outcome = await client.releaseOwnership(netId, { player });
    if (!outcome.granted) {
      this.#log.info(`game.room.releaseOwnership(): the server kept Entity ${entity} owned`, {
        netId,
        player,
        reason: outcome.reason,
        code: outcome.code,
      });
    }
  }

  sendEntityMessage<T>(
    entity: EntityId,
    message: EntityMessageDescriptor<T>,
    payload: T,
    options?: LocalPlayerOptions,
  ): void {
    if (!this.#options.online()) {
      this.#offline.sendEntityMessage(entity, message, payload);
      return;
    }
    const netId = this.#netIdOf(entity, `game.room.sendEntityMessage(${message.name})`);
    this.#options.client.sendEntityMessage(netId, message, payload, {
      player: options?.player ?? 0,
    });
  }

  /**
   * M20 §11.5: the Local Player an ownership request acts for: `options.player`, else the slot of
   * the Character the Entity is (`playerInput.slot`), else 0.
   */
  #actingSlot(entity: EntityId, options: LocalPlayerOptions | undefined): number {
    if (options?.player !== undefined) return options.player;
    return this.#options.world()?.get(entity)?.playerInput?.slot ?? 0;
  }

  /** The slot of the Local Player that owns `netId` (a release acts for the Owner), else null. */
  #ownerSlot(netId: number): number | null {
    const client = this.#options.client;
    const owner = client.ownerOf(netId);
    return owner === null ? null : client.localPlayers.slotOf(owner);
  }

  onEntityMessage<T>(
    message: EntityMessageDescriptor<T>,
    handler: (world: World, entity: EntityId, payload: T, fromPlayerId: number) => void,
  ): () => void {
    return this.#options.onEntityMessage(message, handler);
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
