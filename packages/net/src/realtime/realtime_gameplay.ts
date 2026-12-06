/**
 * The M10 part of the realtime client (contract §11, §12.2): Game Actions with `requestId`
 * correlation, their pending count and timeouts (TAE8113), failures (`GameActionError`, TAE8112)
 * and undecodable results (TAE8114); Game events; Entity messages (local delivery to Entities this
 * client owns); ownership requests and releases; the set of Net Ids this client owns; and the Level
 * flow (`LevelChange` → `LevelReady` → `LevelStart`). M20 §11.5: each of these acts for one of the
 * connection's Players (`{ player: slot }` fills `playerId`), and the owned set covers the guest
 * seats' Entities too.
 *
 * The real client and the replication tests' fake client both delegate to it: they hand every
 * received message to {@link RealtimeGameplay.handle} before their `on` handlers run.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, type ToyArtError } from "@toyart/core";
import {
  decodePayload,
  encodePayload,
  type EntityMessageDescriptor,
  type GameActionDescriptor,
  type GameEventDescriptor,
} from "../game/descriptors.ts";
import { GameActionError, gameErrorInfoOf } from "../game/game_errors.ts";
import type {
  GameActionResult,
  GameEvent,
  OwnershipChanged,
  Snapshot,
  ToClientMessage,
  ToServerMessage,
} from "../generated/protocol.g.ts";
import { realtimeErrors } from "./realtime_errors.ts";
import type {
  JoinedRoom,
  LocalPlayerOption,
  OwnershipOutcome,
  RealtimeLevelFlow,
  RealtimeStatus,
  RealtimeTimers,
} from "./realtime_types.ts";
import { type RequestCounter, type RoomRequestKind, RoomRequests } from "./room_requests.ts";

/** TUNED: a Game Action without a result after this long rejects with TAE8113 (M10 §8.1). */
export const DEFAULT_GAME_ACTION_TIMEOUT_MS = 15_000;

/** What the M10 client part needs from its client. */
export interface GameplayContext {
  readonly timers: RealtimeTimers;
  /** The client's request id counter (shared with the Room requests, M10 §3). */
  readonly ids: RequestCounter;
  /** Timeout of ownership requests (the Room request timeout). */
  readonly requestTimeoutMs: number;
  status(): RealtimeStatus;
  room(): JoinedRoom | null;
  /** Sends a message; throws TAE8111 when not connected. */
  send(message: ToServerMessage): void;
  /** Hands a message to the client's `on` handlers as if the server had sent it. */
  emit(message: ToClientMessage): void;
  /** The connection's guest seats (M20 §11.5). */
  readonly localPlayers: LocalPlayerLookup;
}

/** What the gameplay part reads of the guest seats (`RealtimeLocalPlayersImpl`). */
export interface LocalPlayerLookup {
  playerIdOf(slot: number): number | null;
  slotOf(playerId: number): number | null;
  isCharacterNetId(netId: number): boolean;
  /** The TAE8007 error of a slot without a seat. */
  refusal(slot: number, reason: string): ToyArtError;
}

interface PendingAction {
  readonly action: GameActionDescriptor<unknown, unknown>;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: unknown) => void;
  readonly timer: number;
}

interface EventEntry {
  readonly event: GameEventDescriptor<unknown>;
  readonly handler: (payload: unknown, serverTick: number) => void;
}

const IDLE_FLOW: RealtimeLevelFlow = Object.freeze({ phase: "idle", changeId: 0, level: "" });

/** Game Actions, events, Entity messages, ownership and the Level flow of one client. */
export class RealtimeGameplay {
  readonly #log = getLogger("net");
  readonly #context: GameplayContext;
  readonly #ownershipRequests: RoomRequests;
  readonly #pending = new Map<number, PendingAction>();
  readonly #events = new Map<number, Set<EventEntry>>();
  /** Net Id → the owning Player id, for every Entity one of this connection's Players owns. */
  readonly #owned = new Map<number, number>();
  /** Player Character records of guest seats (forgotten with the seats). */
  readonly #guestCharacters = new Set<number>();
  #levelFlow: RealtimeLevelFlow = IDLE_FLOW;
  #lastServerTick = 0;

  constructor(context: GameplayContext) {
    this.#context = context;
    this.#ownershipRequests = new RoomRequests(
      context.timers,
      context.requestTimeoutMs,
      context.ids,
    );
  }

  /** Game Actions waiting for their result. */
  get pendingActions(): number {
    return this.#pending.size;
  }

  /** The Room's Level flow as this client sees it. */
  get levelFlow(): RealtimeLevelFlow {
    return this.#levelFlow;
  }

  /** True when this client owns `netId` (by the server's messages). */
  ownsNetId(netId: number): boolean {
    return this.#owned.has(netId);
  }

  /** The owning Player id of `netId` when one of this connection's Players owns it, else null. */
  ownerOf(netId: number): number | null {
    return this.#owned.get(netId) ?? null;
  }

  /** `RealtimeClient.callAction`. */
  callAction<Req, Res>(
    action: GameActionDescriptor<Req, Res>,
    request: Req,
    options: { readonly timeoutMs?: number } & LocalPlayerOption = {},
  ): Promise<Res> {
    const status = this.#context.status();
    if (status !== "connected") {
      return Promise.reject(
        realtimeErrors.notConnected({ site: `callAction(${action.name})`, status }),
      );
    }
    let payload: Uint8Array;
    let playerId: number;
    try {
      playerId = this.#wirePlayerId(options);
      payload = encodePayload(action.request, request);
    } catch (error) {
      return Promise.reject(error);
    }
    const timeoutMs = options.timeoutMs ?? DEFAULT_GAME_ACTION_TIMEOUT_MS;
    const requestId = this.#context.ids.next();
    return new Promise<Res>((resolve, reject) => {
      const timer = this.#context.timers.setTimeout(() => {
        this.#pending.delete(requestId);
        reject(realtimeErrors.gameActionTimeout({ action: action.name, timeoutMs }));
      }, timeoutMs);
      this.#pending.set(requestId, {
        action: action as GameActionDescriptor<unknown, unknown>,
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });
      try {
        this.#context.send({
          type: "GameAction",
          data: { requestId, actionTag: action.tag, payload, playerId },
        });
      } catch (error) {
        this.#settle(requestId);
        reject(error);
      }
    });
  }

  /** `RealtimeClient.onEvent`. */
  onEvent<T>(
    event: GameEventDescriptor<T>,
    handler: (payload: T, serverTick: number) => void,
  ): () => void {
    let entries = this.#events.get(event.tag);
    if (entries === undefined) {
      entries = new Set();
      this.#events.set(event.tag, entries);
    }
    const entry: EventEntry = {
      event: event as GameEventDescriptor<unknown>,
      handler: handler as (payload: unknown, serverTick: number) => void,
    };
    entries.add(entry);
    return () => void entries.delete(entry);
  }

  /**
   * `RealtimeClient.sendEntityMessage`: TAE8114 when the payload breaks its schema. To a Net Id
   * this client owns it is delivered locally (an `EntityMessageDelivery` from this Player to the
   * `on` handlers) without sending; otherwise it is sent (TAE8111 when not connected).
   * `{ player: slot }` sends it as that Local Player (TAE8007 `notSeated` without a seat).
   */
  sendEntityMessage<T>(
    netId: number,
    message: EntityMessageDescriptor<T>,
    payload: T,
    options: LocalPlayerOption = {},
  ): void {
    const playerId = this.#wirePlayerId(options);
    const bytes = encodePayload(message.payload, payload);
    const room = this.#context.room();
    if (room !== null && this.#owned.has(netId)) {
      this.#context.emit({
        type: "EntityMessageDelivery",
        data: {
          serverTick: this.#lastServerTick,
          fromPlayerId: playerId === 0 ? room.playerId : playerId,
          netId,
          messageTag: message.tag,
          payload: bytes,
        },
      });
      return;
    }
    this.#context.send({
      type: "EntityMessage",
      data: { netId, messageTag: message.tag, payload: bytes, playerId },
    });
  }

  /** `RealtimeClient.requestOwnership`. */
  requestOwnership(netId: number, options: LocalPlayerOption = {}): Promise<OwnershipOutcome> {
    return this.#ownershipRequest("requestOwnership", netId, options);
  }

  /** `RealtimeClient.releaseOwnership`. */
  releaseOwnership(netId: number, options: LocalPlayerOption = {}): Promise<OwnershipOutcome> {
    return this.#ownershipRequest("releaseOwnership", netId, options);
  }

  /** `RealtimeClient.sendLevelReady`. */
  sendLevelReady(changeId: number, level: string): void {
    this.#context.send({ type: "LevelReady", data: { changeId, level } });
    if (this.#levelFlow.changeId === changeId && this.#levelFlow.phase === "loading") {
      this.#levelFlow = Object.freeze({ phase: "waiting", changeId, level: this.#levelFlow.level });
    }
  }

  /** Applies a received message to the M10 state; the client calls it before its `on` handlers. */
  handle(message: ToClientMessage): void {
    switch (message.type) {
      case "Welcome":
        if (!message.data.resumed || message.data.room === null) this.#forgetRoom();
        else {
          this.#owned.set(message.data.playerNetId, message.data.playerId);
          this.#forgetGuestCharacters();
          for (const seat of message.data.localPlayers) {
            this.#addGuestCharacter(seat.playerNetId, seat.playerId);
          }
        }
        break;
      case "RoomJoined":
        this.#forgetRoom();
        this.#owned.set(message.data.playerNetId, message.data.playerId);
        if (message.data.levelChangeId !== 0) {
          this.#levelFlow = Object.freeze({
            phase: "loading",
            changeId: message.data.levelChangeId,
            level: message.data.room.level,
          });
        }
        break;
      case "RoomLeft":
        this.#forgetRoom();
        break;
      case "Snapshot":
        this.#onSnapshot(message.data);
        break;
      case "OwnershipChanged":
        this.#onOwnershipChanged(message.data);
        break;
      case "GameActionResult":
        this.#onActionResult(message.data);
        break;
      case "GameEvent":
        this.#onEvent(message.data);
        break;
      case "LocalPlayerAdded":
        // Only a seat somebody waited for is kept (the guest seats saw the message first).
        if (this.#context.localPlayers.isCharacterNetId(message.data.playerNetId)) {
          this.#addGuestCharacter(message.data.playerNetId, message.data.playerId);
        }
        break;
      case "LevelChange":
        this.#forgetGuestCharacters(); // the server removed the guest seats (M20 §11.3)
        this.#levelFlow = Object.freeze({
          phase: "loading",
          changeId: message.data.changeId,
          level: message.data.level,
        });
        break;
      case "LevelStart":
        this.#levelFlow = IDLE_FLOW;
        break;
    }
  }

  /** Rejects every waiting Game Action and ownership request with `error(kind)`. */
  rejectAll(error: (kind: RoomRequestKind) => ToyArtError): void {
    for (const [requestId, pending] of [...this.#pending]) {
      this.#settle(requestId);
      pending.reject(error("callAction"));
    }
    this.#ownershipRequests.rejectAll(error);
  }

  /**
   * Forgets a guest seat that was given back (`localPlayers.remove`): its Player Character record
   * and every Entity it owned. The server releases those, and nothing may act for the seat's
   * Player id any more (TAE8905).
   */
  forgetGuestSeat(playerNetId: number, playerId: number): void {
    this.#guestCharacters.delete(playerNetId);
    for (const [netId, owner] of [...this.#owned]) {
      if (owner === playerId || netId === playerNetId) this.#owned.delete(netId);
    }
  }

  #forgetRoom(): void {
    this.#owned.clear();
    this.#guestCharacters.clear();
    this.#levelFlow = IDLE_FLOW;
  }

  #addGuestCharacter(netId: number, playerId: number): void {
    this.#guestCharacters.add(netId);
    this.#owned.set(netId, playerId);
  }

  #forgetGuestCharacters(): void {
    for (const netId of this.#guestCharacters) this.#owned.delete(netId);
    this.#guestCharacters.clear();
  }

  /**
   * The wire `playerId` of `options.player`: 0 for the primary Player (slot 0 or absent), else the
   * guest seat's Player id. Throws TAE8007 `notSeated` for a slot without a seat.
   */
  #wirePlayerId(options: LocalPlayerOption): number {
    const slot = options.player ?? 0;
    if (slot === 0) return 0;
    const playerId = this.#context.localPlayers.playerIdOf(slot);
    if (playerId === null) throw this.#context.localPlayers.refusal(slot, "notSeated");
    return playerId;
  }

  #ownershipRequest(
    kind: "requestOwnership" | "releaseOwnership",
    netId: number,
    options: LocalPlayerOption,
  ): Promise<OwnershipOutcome> {
    const status = this.#context.status();
    if (status !== "connected") {
      return Promise.reject(realtimeErrors.notConnected({ site: `${kind}()`, status }));
    }
    let playerId: number;
    try {
      playerId = this.#wirePlayerId(options);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.#ownershipRequests.start<OwnershipChanged>(
      kind,
      "OwnershipChanged",
      (requestId) =>
        this.#context.send({
          type: kind === "requestOwnership" ? "RequestOwnership" : "ReleaseOwnership",
          data: { requestId, netId, playerId },
        }),
    ).then((answer) =>
      Object.freeze({
        granted: answer.granted,
        ownerPlayerId: answer.ownerPlayerId,
        reason: answer.reason,
        code: answer.code,
      })
    );
  }

  #onSnapshot(snapshot: Snapshot): void {
    this.#lastServerTick = snapshot.serverTick;
    const room = this.#context.room();
    if (room === null) return;
    const players = this.#context.localPlayers;
    for (const spawn of snapshot.spawns) {
      if (players.isCharacterNetId(spawn.netId)) continue;
      this.#setOwner(spawn.netId, spawn.ownerPlayerId);
    }
    for (const update of snapshot.updates) {
      if (update.owner !== null && !players.isCharacterNetId(update.netId)) {
        this.#setOwner(update.netId, update.owner);
      }
    }
    for (const netId of snapshot.despawns) {
      if (!players.isCharacterNetId(netId)) this.#owned.delete(netId);
    }
  }

  #onOwnershipChanged(changed: OwnershipChanged): void {
    // Every answer names the Owner after it: this client owns the Entity exactly when one of its
    // Players is named.
    if (this.#context.room() !== null) this.#setOwner(changed.netId, changed.ownerPlayerId);
    if (changed.requestId !== 0) {
      this.#ownershipRequests.answer("OwnershipChanged", changed.requestId, changed);
    }
  }

  /** Records `ownerPlayerId` as the Owner of `netId` when it is one of this connection's Players. */
  #setOwner(netId: number, ownerPlayerId: number): void {
    if (this.#context.localPlayers.slotOf(ownerPlayerId) !== null) {
      this.#owned.set(netId, ownerPlayerId);
    } else {
      this.#owned.delete(netId);
    }
  }

  #onActionResult(result: GameActionResult): void {
    const pending = this.#pending.get(result.requestId);
    if (pending === undefined) {
      this.#log.debug(`GameActionResult for unknown request ${result.requestId} ignored`);
      return;
    }
    this.#settle(result.requestId);
    const action = pending.action;
    if (!result.ok) {
      const error = result.error ?? { code: "", key: "", params: [] };
      pending.reject(new GameActionError(action.name, gameErrorInfoOf(error)));
      return;
    }
    try {
      pending.resolve(decodePayload(action.result, result.payload, `${action.name} result`));
    } catch (error) {
      pending.reject(error);
    }
  }

  #onEvent(event: GameEvent): void {
    const entries = this.#events.get(event.eventTag);
    if (entries === undefined || entries.size === 0) {
      this.#log.debug(`GameEvent with unregistered tag ${event.eventTag} ignored`);
      return;
    }
    for (const entry of [...entries]) {
      let payload: unknown;
      try {
        payload = decodePayload(entry.event.payload, event.payload, `${entry.event.name} event`);
      } catch (error) {
        this.#log.error(`a ${entry.event.name} event was not delivered`, error);
        continue;
      }
      try {
        entry.handler(payload, event.serverTick);
      } catch (error) {
        this.#log.error(`a ${entry.event.name} event handler threw`, error);
      }
    }
  }

  #settle(requestId: number): void {
    const pending = this.#pending.get(requestId);
    if (pending === undefined) return;
    this.#context.timers.clearTimeout(pending.timer);
    this.#pending.delete(requestId);
  }
}
