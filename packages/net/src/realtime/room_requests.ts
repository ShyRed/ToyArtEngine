/**
 * Room requests of the realtime client (M09 contract §7.1, §8; M10 §3, §12.2): each request gets a
 * `requestId` from the client's one counter (from 1, uint32, wrapping to 1; Game Actions and
 * ownership requests share it) and waits for its answer (`RoomList`, `RoomJoined`, `RoomRefused`,
 * `RoomLeft`, `OwnershipChanged`) or a timeout (TAE8104 with `reason: "timeout"`).
 *
 * Internal module.
 *
 * @module
 */

import type { ToyArtError } from "@toyart/core";
import type { RoomRefused } from "../generated/protocol.g.ts";
import { realtimeErrors } from "./realtime_errors.ts";
import type { RealtimeTimers } from "./realtime_types.ts";

/** The public method a request came from (named in TAE8104). */
export type RoomRequestKind =
  | "listRooms"
  | "createRoom"
  | "joinRoom"
  | "quickJoin"
  | "leaveRoom"
  | "requestOwnership"
  | "releaseOwnership"
  | "callAction"
  | "localPlayers.add";

/** The answer messages a request can resolve with. */
export type RoomAnswerType = "RoomList" | "RoomJoined" | "RoomLeft" | "OwnershipChanged";

/** The client's one request id counter (M10 §3: Room requests, Game Actions, ownership). */
export class RequestCounter {
  #lastId = 0;

  /** The next id: from 1, uint32, wrapping to 1. */
  next(): number {
    this.#lastId = this.#lastId >= 0xffffffff ? 1 : this.#lastId + 1;
    return this.#lastId;
  }
}

interface PendingRequest {
  readonly kind: RoomRequestKind;
  readonly answer: RoomAnswerType;
  readonly resolve: (data: unknown) => void;
  readonly reject: (error: ToyArtError) => void;
  readonly timer: number;
}

/** The requests in flight of one client. */
export class RoomRequests {
  readonly #pending = new Map<number, PendingRequest>();
  readonly #timers: RealtimeTimers;
  readonly #timeoutMs: number;
  readonly #ids: RequestCounter;

  constructor(
    timers: RealtimeTimers,
    timeoutMs: number,
    ids: RequestCounter = new RequestCounter(),
  ) {
    this.#timers = timers;
    this.#timeoutMs = timeoutMs;
    this.#ids = ids;
  }

  /** Number of requests waiting for an answer. */
  get size(): number {
    return this.#pending.size;
  }

  /**
   * Starts a request: `send(requestId)` sends it; the promise resolves with the answer's data or
   * rejects with TAE8104. A throwing `send` rejects with its error.
   */
  start<T>(
    kind: RoomRequestKind,
    answer: RoomAnswerType,
    send: (requestId: number) => void,
  ): Promise<T> {
    const requestId = this.#ids.next();
    return new Promise<T>((resolve, reject) => {
      const timer = this.#timers.setTimeout(() => {
        this.#pending.delete(requestId);
        reject(realtimeErrors.roomRequestFailed({ request: kind, reason: "timeout", code: "" }));
      }, this.#timeoutMs);
      this.#pending.set(requestId, {
        kind,
        answer,
        resolve: resolve as (data: unknown) => void,
        reject,
        timer,
      });
      try {
        send(requestId);
      } catch (error) {
        this.#settle(requestId);
        reject(error);
      }
    });
  }

  /** Resolves the request an answer belongs to; false when no request waits for it. */
  answer(type: RoomAnswerType, requestId: number, data: unknown): boolean {
    const pending = this.#pending.get(requestId);
    if (pending === undefined || pending.answer !== type) return false;
    this.#settle(requestId);
    pending.resolve(data);
    return true;
  }

  /** Rejects the request a `RoomRefused` belongs to with TAE8104 (`details.reason`). */
  refuse(refused: RoomRefused): boolean {
    const pending = this.#pending.get(refused.requestId);
    if (pending === undefined) return false;
    this.#settle(refused.requestId);
    pending.reject(
      realtimeErrors.roomRequestFailed({
        request: pending.kind,
        reason: refused.reason,
        code: refused.code,
      }),
    );
    return true;
  }

  /** Rejects every waiting request with `error(kind)`. */
  rejectAll(error: (kind: RoomRequestKind) => ToyArtError): void {
    for (const [requestId, pending] of [...this.#pending]) {
      this.#settle(requestId);
      pending.reject(error(pending.kind));
    }
  }

  #settle(requestId: number): void {
    const pending = this.#pending.get(requestId);
    if (pending === undefined) return;
    this.#timers.clearTimeout(pending.timer);
    this.#pending.delete(requestId);
  }
}
