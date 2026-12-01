/**
 * The Room methods of the realtime client (M09 contract §7.1, §8): list, create, join by Room id
 * or Join Code, quick join and leave. Requests are refused with TAE8111 while not connected; a
 * `RoomRefused` or a timeout rejects with TAE8104. The client applies the answers to its own state
 * (`room`, the Component name table) and then hands them here.
 *
 * Internal module.
 *
 * @module
 */

import type { ToyArtError } from "@toyart/core";
import type {
  RoomInfo,
  RoomJoined,
  RoomRefused,
  ToServerMessage,
} from "../generated/protocol.g.ts";
import { realtimeErrors } from "./realtime_errors.ts";
import type { JoinedRoom, RealtimeStatus, RealtimeTimers } from "./realtime_types.ts";
import {
  type RequestCounter,
  type RoomAnswerType,
  type RoomRequestKind,
  RoomRequests,
} from "./room_requests.ts";

/** What the Room methods need from the client. */
export interface RoomsContext {
  readonly timers: RealtimeTimers;
  readonly timeoutMs: number;
  /** The client's request id counter (shared with Game Actions and ownership requests). */
  readonly ids: RequestCounter;
  status(): RealtimeStatus;
  room(): JoinedRoom | null;
  send(message: ToServerMessage): void;
}

/** The Room requests of one client. */
export class RealtimeRooms {
  /** Component names sent with create, join and quick join. */
  declared: readonly string[] = [];
  readonly #context: RoomsContext;
  readonly #requests: RoomRequests;

  constructor(context: RoomsContext) {
    this.#context = context;
    this.#requests = new RoomRequests(context.timers, context.timeoutMs, context.ids);
  }

  /** The public Room of a `RoomJoined`. */
  joined(data: RoomJoined): JoinedRoom {
    return Object.freeze({
      info: data.room,
      playerId: data.playerId,
      playerNetId: data.playerNetId,
      joinedServerTick: data.serverTick,
      worldId: data.worldId,
      hostPlayerId: data.hostPlayerId,
    });
  }

  listRooms(level: string): Promise<readonly RoomInfo[]> {
    return this.#start<readonly RoomInfo[]>("listRooms", "RoomList", (requestId) => ({
      type: "ListRooms",
      data: { requestId, level },
    }));
  }

  createRoom(
    options: { readonly level: string; readonly isPrivate?: boolean },
  ): Promise<JoinedRoom> {
    return this.#start<JoinedRoom>("createRoom", "RoomJoined", (requestId) => ({
      type: "CreateRoom",
      data: {
        requestId,
        level: options.level,
        isPrivate: options.isPrivate === true,
        components: [...this.declared],
      },
    }));
  }

  joinRoom(
    target: { readonly joinCode: string } | { readonly roomId: string },
  ): Promise<JoinedRoom> {
    const roomId = "roomId" in target ? target.roomId : "";
    // Join Codes are case-insensitive; the server's codes are upper case.
    const joinCode = "joinCode" in target ? target.joinCode.trim().toUpperCase() : "";
    return this.#start<JoinedRoom>("joinRoom", "RoomJoined", (requestId) => ({
      type: "JoinRoom",
      data: { requestId, roomId, joinCode, components: [...this.declared] },
    }));
  }

  quickJoin(level: string): Promise<JoinedRoom> {
    return this.#start<JoinedRoom>("quickJoin", "RoomJoined", (requestId) => ({
      type: "QuickJoin",
      data: { requestId, level, components: [...this.declared] },
    }));
  }

  /** Resolves at once when not in a Room. */
  leaveRoom(): Promise<void> {
    if (this.#context.status() === "connected" && this.#context.room() === null) {
      return Promise.resolve();
    }
    return this.#start<void>("leaveRoom", "RoomLeft", (requestId) => ({
      type: "LeaveRoom",
      data: { requestId },
    }));
  }

  /** An answer arrived (requestId 0 or unknown: server-initiated, ignored here). */
  answered(type: RoomAnswerType, requestId: number, data: unknown): void {
    if (requestId !== 0) this.#requests.answer(type, requestId, data);
  }

  /** A `RoomRefused` arrived. */
  refused(refused: RoomRefused): void {
    this.#requests.refuse(refused);
  }

  /** Rejects every waiting request. */
  rejectAll(error: (kind: RoomRequestKind) => ToyArtError): void {
    this.#requests.rejectAll(error);
  }

  #start<T>(
    kind: RoomRequestKind,
    answer: RoomAnswerType,
    message: (requestId: number) => ToServerMessage,
  ): Promise<T> {
    const status = this.#context.status();
    if (status !== "connected") {
      return Promise.reject(realtimeErrors.notConnected({ site: `${kind}()`, status }));
    }
    return this.#requests.start<T>(
      kind,
      answer,
      (requestId) => this.#context.send(message(requestId)),
    );
  }
}
