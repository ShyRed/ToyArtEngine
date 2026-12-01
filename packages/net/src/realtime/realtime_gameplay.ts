/**
 * The M10 part of the realtime client (contract §11, §12.2): Game Actions with `requestId`
 * correlation, their pending count and timeouts (TAE8113), failures (`GameActionError`, TAE8112)
 * and undecodable results (TAE8114); Game events; Entity messages (local delivery to Entities this
 * client owns); ownership requests and releases; the set of Net Ids this client owns; and the Level
 * flow (`LevelChange` → `LevelReady` → `LevelStart`).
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
  readonly #owned = new Set<number>();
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

  /** `RealtimeClient.callAction`. */
  callAction<Req, Res>(
    action: GameActionDescriptor<Req, Res>,
    request: Req,
    options: { readonly timeoutMs?: number } = {},
  ): Promise<Res> {
    const status = this.#context.status();
    if (status !== "connected") {
      return Promise.reject(
        realtimeErrors.notConnected({ site: `callAction(${action.name})`, status }),
      );
    }
    let payload: Uint8Array;
    try {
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
          data: { requestId, actionTag: action.tag, payload },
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
   */
  sendEntityMessage<T>(netId: number, message: EntityMessageDescriptor<T>, payload: T): void {
    const bytes = encodePayload(message.payload, payload);
    const room = this.#context.room();
    if (room !== null && this.#owned.has(netId)) {
      this.#context.emit({
        type: "EntityMessageDelivery",
        data: {
          serverTick: this.#lastServerTick,
          fromPlayerId: room.playerId,
          netId,
          messageTag: message.tag,
          payload: bytes,
        },
      });
      return;
    }
    this.#context.send({
      type: "EntityMessage",
      data: { netId, messageTag: message.tag, payload: bytes },
    });
  }

  /** `RealtimeClient.requestOwnership`. */
  requestOwnership(netId: number): Promise<OwnershipOutcome> {
    return this.#ownershipRequest("requestOwnership", netId);
  }

  /** `RealtimeClient.releaseOwnership`. */
  releaseOwnership(netId: number): Promise<OwnershipOutcome> {
    return this.#ownershipRequest("releaseOwnership", netId);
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
        else this.#owned.add(message.data.playerNetId);
        break;
      case "RoomJoined":
        this.#forgetRoom();
        this.#owned.add(message.data.playerNetId);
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
      case "LevelChange":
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

  #forgetRoom(): void {
    this.#owned.clear();
    this.#levelFlow = IDLE_FLOW;
  }

  #ownershipRequest(
    kind: "requestOwnership" | "releaseOwnership",
    netId: number,
  ): Promise<OwnershipOutcome> {
    const status = this.#context.status();
    if (status !== "connected") {
      return Promise.reject(realtimeErrors.notConnected({ site: `${kind}()`, status }));
    }
    return this.#ownershipRequests.start<OwnershipChanged>(
      kind,
      "OwnershipChanged",
      (requestId) =>
        this.#context.send({
          type: kind === "requestOwnership" ? "RequestOwnership" : "ReleaseOwnership",
          data: { requestId, netId },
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
    for (const spawn of snapshot.spawns) {
      if (spawn.netId === room.playerNetId) continue;
      this.#setOwned(spawn.netId, spawn.ownerPlayerId === room.playerId);
    }
    for (const update of snapshot.updates) {
      if (update.owner !== null && update.netId !== room.playerNetId) {
        this.#setOwned(update.netId, update.owner === room.playerId);
      }
    }
    for (const netId of snapshot.despawns) {
      if (netId !== room.playerNetId) this.#owned.delete(netId);
    }
  }

  #onOwnershipChanged(changed: OwnershipChanged): void {
    const room = this.#context.room();
    // Every answer names the Owner after it: this client owns the Entity exactly when it is named.
    if (room !== null) this.#setOwned(changed.netId, changed.ownerPlayerId === room.playerId);
    if (changed.requestId !== 0) {
      this.#ownershipRequests.answer("OwnershipChanged", changed.requestId, changed);
    }
  }

  #setOwned(netId: number, owned: boolean): void {
    if (owned) this.#owned.add(netId);
    else this.#owned.delete(netId);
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
