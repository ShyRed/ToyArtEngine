/**
 * The M10 part of `game.room` (contract §13.1): the Game World, the host, the Level flow, the
 * inventory, invite links, Level changes, saves, ownership and Entity messages. This file holds the
 * types and the offline implementation: every method rejects with TAE8111 except `inviteLink()`
 * (null) and `onEntityMessage` (registers; never called).
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type { LocalPlayerSlot } from "@toyart/input";
import { type EntityMessageDescriptor, type InventorySlot, realtimeErrors } from "@toyart/net";

/** The Level flow of a Room (§11): idle, loading the new Level, or waiting for the others. */
export interface LevelFlowState {
  readonly phase: "idle" | "loading" | "waiting";
  /** The running Level change's id; 0 when none ran. */
  readonly changeId: number;
}

/** `game.room.inventory`: this Player's inventory (GPK-08); empty while offline. */
export interface InventoryView {
  readonly slots: readonly InventorySlot[];
  /** Bumped by every server change (0 offline). */
  readonly revision: number;
  /** How many of `itemId` the inventory holds. */
  count(itemId: string): number;
  /** Built-in `InventoryMove`: move, stack, split or swap. */
  move(fromSlot: number, toSlot: number, count: number): Promise<void>;
  /** Built-in `InventoryDiscard`. */
  discard(slot: number, count: number): Promise<void>;
  /** Calls `listener` after every inventory change. */
  onChange(listener: (view: InventoryView) => void): () => void;
}

/** M20 §11.5: which Local Player acts in the Room (its guest seat's Player id fills `playerId`). */
export interface LocalPlayerOptions {
  /** The Local Player slot; slots 1–3 need a guest seat (TAE8007 `notSeated`). Default 0. */
  readonly player?: LocalPlayerSlot;
}

/** What M10 adds to `game.room` (§13.1). */
export interface GameRoomExtras {
  /** The Game World id of the Room, or null (offline, or persistence off). */
  readonly worldId: string | null;
  /** The Room's host, or null outside a Room. */
  readonly hostPlayerId: number | null;
  /** True when this Player is the Room's host. */
  readonly isHost: boolean;
  readonly levelFlow: LevelFlowState;
  readonly inventory: InventoryView;
  /** `<origin><path>#join=CODE` while in a Room (private Rooms included), else null. */
  inviteLink(): string | null;
  /** Built-in `ChangeLevel` (the host by default, `Realtime:LevelChange`). */
  changeLevel(level: string, reason?: "change" | "restart" | "roundEnd"): Promise<void>;
  /** Built-in `SaveNow`: this Player's save and the Game World. */
  saveNow(): Promise<void>;
  /**
   * Asks to own a networked Entity; resolves true when granted. It asks as `options.player`
   * (M20 §11.5), else as the Local Player whose Character the Entity is (`playerInput.slot`),
   * else slot 0.
   */
  requestOwnership(entity: EntityId, options?: LocalPlayerOptions): Promise<boolean>;
  /**
   * Gives an owned Entity back to its default authority. It releases as `options.player`, else as
   * the Local Player that owns the Entity now (`RealtimeClient.ownerOf`), else as the one chosen
   * like requestOwnership. A release the server denies is logged at info and resolves too.
   */
  releaseOwnership(entity: EntityId, options?: LocalPlayerOptions): Promise<void>;
  /**
   * Sends an Entity message to the Entity's Owner (delivered locally when this client owns it),
   * from Local Player `options.player` (default slot 0; M20 §11.5).
   */
  sendEntityMessage<T>(
    entity: EntityId,
    message: EntityMessageDescriptor<T>,
    payload: T,
    options?: LocalPlayerOptions,
  ): void;
  /** Handles Entity messages of one kind sent to Entities this client owns. */
  onEntityMessage<T>(
    message: EntityMessageDescriptor<T>,
    handler: (world: World, entity: EntityId, payload: T, fromPlayerId: number) => void,
  ): () => void;
}

/** The offline inventory: no slots, every change rejects with TAE8111. */
export function offlineInventoryView(): InventoryView {
  const view: InventoryView = {
    slots: [],
    revision: 0,
    count: () => 0,
    move: () => offline("game.room.inventory.move()"),
    discard: () => offline("game.room.inventory.discard()"),
    onChange: () => () => {},
  };
  return view;
}

/** The M10 members of `game.room` without realtime (§13.1). */
export function offlineRoomExtras(): GameRoomExtras {
  return {
    worldId: null,
    hostPlayerId: null,
    isHost: false,
    levelFlow: { phase: "idle", changeId: 0 },
    inventory: offlineInventoryView(),
    inviteLink: () => null,
    changeLevel: () => offline("game.room.changeLevel()"),
    saveNow: () => offline("game.room.saveNow()"),
    requestOwnership: () => offline("game.room.requestOwnership()"),
    releaseOwnership: () => offline("game.room.releaseOwnership()"),
    sendEntityMessage: () => {
      throw realtimeErrors.notConnected({
        site: "game.room.sendEntityMessage()",
        status: "offline",
      });
    },
    onEntityMessage: () => () => {},
  };
}

function offline<T>(site: string): Promise<T> {
  return Promise.reject(realtimeErrors.notConnected({ site, status: "offline" }));
}
