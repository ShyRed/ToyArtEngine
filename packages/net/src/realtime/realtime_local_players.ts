/**
 * Guest seats of the realtime client (M20 contract §11.5, ADR 0102): Local Players 1–3 of this
 * connection join its Room as Players of their own. `add(slot)` sends `AddLocalPlayer` and waits
 * for `LocalPlayerAdded` (the seat) or `LocalPlayerRefused` (TAE8007, logged at info); an `add`
 * that times out (TAE8104) sends `RemoveLocalPlayer` for the slot, so the server gives back a
 * reservation it may still hold before the caller tries again; `remove` sends `RemoveLocalPlayer`. The server removes every guest seat when the Room is left or changed
 * and when the Level changes, so the seats are forgotten on `RoomJoined`, `RoomLeft`,
 * `LevelChange` and a Welcome that did not resume; a resumed Welcome re-binds the seats it lists
 * (`Welcome.localPlayers`). The engine's `game.room` glue seats its Local Players again after
 * `RoomJoined` and `LevelStart`, and removes resumed seats whose slot is no longer joined.
 *
 * The real client and the replication tests' fake client both delegate to it.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, type ToyArtError } from "@toyart/core";
import type {
  LocalPlayerAdded,
  LocalPlayerRefused,
  ToClientMessage,
  ToServerMessage,
} from "../generated/protocol.g.ts";
import { netErrors } from "../net_errors.ts";
import { realtimeErrors } from "./realtime_errors.ts";
import type {
  JoinedRoom,
  LocalPlayerSeatInfo,
  RealtimeLocalPlayers,
  RealtimeStatus,
  RealtimeTimers,
} from "./realtime_types.ts";
import type { RequestCounter, RoomRequestKind } from "./room_requests.ts";

/** The first and last guest seat slot (slot 0 is the primary Player). */
export const FIRST_GUEST_SLOT = 1;
/** The last guest seat slot: one connection carries at most 4 Players (M20 invariant 8). */
export const LAST_GUEST_SLOT = 3;

/** What the guest seats need from their client. */
export interface LocalPlayersContext {
  readonly timers: RealtimeTimers;
  /** The client's request id counter (shared with every other request). */
  readonly ids: RequestCounter;
  /** Timeout of `add` (the Room request timeout; TAE8104 `timeout`). */
  readonly requestTimeoutMs: number;
  status(): RealtimeStatus;
  room(): JoinedRoom | null;
  /** The Component names sent with Room requests (the default of `add`). */
  declared(): readonly string[];
  /** Sends a message; throws TAE8111 when not connected. */
  send(message: ToServerMessage): void;
  /** A seat given back with `remove` (the gameplay part forgets its Player Character record). */
  seatRemoved(seat: LocalPlayerSeatInfo): void;
}

interface PendingAdd {
  readonly requestId: number;
  readonly resolve: (seat: LocalPlayerSeatInfo) => void;
  readonly reject: (error: unknown) => void;
  readonly timer: number;
}

/** The guest seats of one connection. */
export class RealtimeLocalPlayersImpl implements RealtimeLocalPlayers {
  readonly #log = getLogger("net");
  readonly #context: LocalPlayersContext;
  readonly #seats = new Map<number, LocalPlayerSeatInfo>();
  readonly #pending = new Map<number, PendingAdd>();
  readonly #listeners = new Set<(localPlayers: RealtimeLocalPlayers) => void>();

  constructor(context: LocalPlayersContext) {
    this.#context = context;
  }

  get seats(): ReadonlyMap<number, LocalPlayerSeatInfo> {
    return this.#seats;
  }

  get pendingSlots(): ReadonlySet<number> {
    return new Set(this.#pending.keys());
  }

  playerIdOf(slot: number): number | null {
    const room = this.#context.room();
    if (room === null) return null;
    if (slot === 0) return room.playerId;
    return this.#seats.get(slot)?.playerId ?? null;
  }

  slotOf(playerId: number): number | null {
    const room = this.#context.room();
    if (room === null || playerId === 0) return null;
    if (playerId === room.playerId) return 0;
    for (const seat of this.#seats.values()) {
      if (seat.playerId === playerId) return seat.slot;
    }
    return null;
  }

  isCharacterNetId(netId: number): boolean {
    const room = this.#context.room();
    if (room === null) return false;
    if (netId === room.playerNetId) return true;
    for (const seat of this.#seats.values()) {
      if (seat.playerNetId === netId) return true;
    }
    return false;
  }

  add(slot: number, components?: readonly string[]): Promise<LocalPlayerSeatInfo> {
    if (!Number.isInteger(slot) || slot < FIRST_GUEST_SLOT || slot > LAST_GUEST_SLOT) {
      return Promise.reject(
        new RangeError(`Local Player slot ${slot} has no guest seat; use slots 1 to 3`),
      );
    }
    const seated = this.#seats.get(slot);
    if (seated !== undefined) return Promise.resolve(seated);
    if (this.#pending.has(slot)) {
      return Promise.reject(
        new Error(`Local Player slot ${slot} is already being seated; wait for that request`),
      );
    }
    const status = this.#context.status();
    if (status !== "connected") {
      return Promise.reject(realtimeErrors.notConnected({ site: "localPlayers.add()", status }));
    }
    if (this.#context.room() === null) {
      return Promise.reject(this.#refused(slot, "notInRoom"));
    }
    const requestId = this.#context.ids.next();
    return new Promise<LocalPlayerSeatInfo>((resolve, reject) => {
      const timer = this.#context.timers.setTimeout(() => {
        this.#pending.delete(slot);
        // The server may still hold a reservation for the slot: give it back, so a retry finds
        // the slot free instead of being refused `busy` (or answered with a seat nobody waits for).
        if (this.#context.status() === "connected" && !this.#seats.has(slot)) {
          this.#context.send({ type: "RemoveLocalPlayer", data: { slot } });
        }
        reject(realtimeErrors.roomRequestFailed({
          request: "localPlayers.add",
          reason: "timeout",
          code: "",
        }));
      }, this.#context.requestTimeoutMs);
      this.#pending.set(slot, { requestId, resolve, reject, timer });
      try {
        this.#context.send({
          type: "AddLocalPlayer",
          data: { requestId, slot, components: [...(components ?? this.#context.declared())] },
        });
      } catch (error) {
        this.#settle(slot);
        reject(error);
      }
    });
  }

  remove(slot: number): void {
    const seat = this.#seats.get(slot);
    if (seat === undefined) return;
    this.#seats.delete(slot);
    this.#context.seatRemoved(seat);
    if (this.#context.status() === "connected") {
      this.#context.send({ type: "RemoveLocalPlayer", data: { slot } });
    }
    this.#notify();
  }

  onChange(listener: (localPlayers: RealtimeLocalPlayers) => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  /** Applies a received message; the client calls it before its `on` handlers. */
  handle(message: ToClientMessage): void {
    switch (message.type) {
      case "Welcome":
        if (message.data.resumed && message.data.room !== null) {
          this.#rebind(message.data.localPlayers);
        } else {
          this.#clear();
        }
        break;
      case "RoomJoined":
      case "RoomLeft":
      case "LevelChange":
        this.#clear(); // The server removed every guest seat (M20 §11.3).
        break;
      case "LocalPlayerAdded":
        this.#onAdded(message.data);
        break;
      case "LocalPlayerRefused":
        this.#onRefused(message.data);
        break;
    }
  }

  /** Rejects every waiting `add` with `error` (the connection was lost or closed). */
  rejectAll(error: (kind: RoomRequestKind) => ToyArtError): void {
    for (const [slot, pending] of [...this.#pending]) {
      this.#settle(slot);
      pending.reject(error("localPlayers.add"));
    }
  }

  /** The TAE8007 error for `slot` (refused by the server, or acting without a seat). */
  refusal(slot: number, reason: string): ToyArtError {
    return netErrors.localPlayerRefused({ slot, reason });
  }

  #onAdded(added: LocalPlayerAdded): void {
    const pending = this.#pending.get(added.slot);
    if (pending === undefined || pending.requestId !== added.requestId) {
      // Nobody waits (it timed out or the Room changed): the server holds a seat the game does
      // not use, so give it back. A newer request for the slot is answered with that seat again.
      this.#log.debug(`LocalPlayerAdded for slot ${added.slot} nobody waits for; removing it`);
      if (
        this.#context.status() === "connected" && !this.#seats.has(added.slot) &&
        pending === undefined
      ) {
        this.#context.send({ type: "RemoveLocalPlayer", data: { slot: added.slot } });
      }
      return;
    }
    this.#settle(added.slot);
    const seat: LocalPlayerSeatInfo = Object.freeze({
      slot: added.slot,
      playerId: added.playerId,
      playerNetId: added.playerNetId,
      spawn: added.spawn === null ? null : Object.freeze({ ...added.spawn }),
    });
    this.#seats.set(added.slot, seat);
    this.#notify();
    pending.resolve(seat);
  }

  #onRefused(refused: LocalPlayerRefused): void {
    const pending = this.#pending.get(refused.slot);
    if (pending === undefined || pending.requestId !== refused.requestId) return;
    this.#settle(refused.slot);
    pending.reject(this.#refused(refused.slot, refused.reason));
  }

  /** TAE8007, logged at info. */
  #refused(slot: number, reason: string): ToyArtError {
    const error = this.refusal(slot, reason);
    this.#log.info(error.message, { code: error.code, slot, reason });
    return error;
  }

  #rebind(seats: readonly { slot: number; playerId: number; playerNetId: number }[]): void {
    this.#seats.clear();
    for (const seat of seats) {
      this.#seats.set(
        seat.slot,
        Object.freeze({
          slot: seat.slot,
          playerId: seat.playerId,
          playerNetId: seat.playerNetId,
          spawn: null,
        }),
      );
    }
    this.#notify();
  }

  #clear(): void {
    if (this.#seats.size === 0) return;
    this.#seats.clear();
    this.#notify();
  }

  #settle(slot: number): void {
    const pending = this.#pending.get(slot);
    if (pending === undefined) return;
    this.#context.timers.clearTimeout(pending.timer);
    this.#pending.delete(slot);
  }

  #notify(): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener(this);
      } catch (error) {
        this.#log.error("a localPlayers change listener threw", error);
      }
    }
  }
}
