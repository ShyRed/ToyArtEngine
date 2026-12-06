/**
 * Guest seats of the fake realtime server (M20 contract §11.3, ADR 0102), small on purpose: a
 * connection's primary Player seats Local Players 1–3 in its Room with `AddLocalPlayer`. A guest
 * seat is a {@link FakePlayer} with its own Player id and Player Character record that is not a
 * Room member (no Snapshots, Level flow or host election of its own); it counts against the Room's
 * Player limit, and messages for it go to its primary's connection. Seats go when the primary
 * leaves or changes its Room, when its session ends and when the Room's Level changes.
 *
 * Not shipped API.
 *
 * @module
 */

import type { AddLocalPlayer, LocalPlayerSeat, ToClientMessage } from "../generated/protocol.g.ts";
import type { FakePlayer, FakeRoom } from "./fake_realtime_room.ts";

/** One guest seat. */
interface GuestSeat {
  readonly slot: number;
  readonly primary: FakePlayer;
  readonly player: FakePlayer;
}

/** The guest seats of every connection of one fake server. */
export class FakeGuestSeats {
  readonly #byPrimary = new Map<number, Map<number, GuestSeat>>();
  readonly #byGuest = new Map<number, GuestSeat>();

  /** Guest seats in `room` (they count against its Player limit). */
  countIn(room: FakeRoom): number {
    let count = 0;
    for (const seat of this.#byGuest.values()) if (seat.player.room === room) count += 1;
    return count;
  }

  /** The primary Player id of a guest seat's Player id, else `playerId` itself. */
  connectionPlayerOf(playerId: number): number {
    return this.#byGuest.get(playerId)?.primary.playerId ?? playerId;
  }

  /**
   * The Player a message with `playerId` acts for: the primary (0 or its own id) or one of its
   * guest seats; null for any other id (the real server closes with TAE8905).
   */
  acting(primary: FakePlayer, playerId: number): FakePlayer | null {
    if (playerId === 0 || playerId === primary.playerId) return primary;
    const seat = this.#byGuest.get(playerId);
    return seat !== undefined && seat.primary === primary ? seat.player : null;
  }

  /** The seats of `primary` as `Welcome.localPlayers` lists them. */
  seatsOf(primary: FakePlayer): LocalPlayerSeat[] {
    return [...(this.#byPrimary.get(primary.playerId)?.values() ?? [])].map((seat) => ({
      slot: seat.slot,
      playerId: seat.player.playerId,
      playerNetId: seat.player.netId,
    }));
  }

  /**
   * Answers `AddLocalPlayer`: `LocalPlayerRefused` (`notInRoom`, `full`, `busy`), or the seat's
   * `LocalPlayerAdded`; a slot already seated is answered with its seat again (the real server
   * does the same for a repeated request); null for a malformed request (slot outside 1–3).
   */
  add(
    primary: FakePlayer,
    request: AddLocalPlayer,
    playerId: number,
    maxPlayers: (room: FakeRoom) => number,
  ): ToClientMessage | null {
    const { requestId, slot } = request;
    const seats = this.#byPrimary.get(primary.playerId) ?? new Map<number, GuestSeat>();
    if (slot < 1 || slot > 3) return null;
    const seated = seats.get(slot);
    if (seated !== undefined) {
      const { playerId, netId } = seated.player;
      return {
        type: "LocalPlayerAdded",
        data: { requestId, slot, playerId, playerNetId: netId, spawn: null },
      };
    }
    const room = primary.room;
    const refuse = (reason: "notInRoom" | "full" | "busy"): ToClientMessage => ({
      type: "LocalPlayerRefused",
      data: { requestId, slot, reason },
    });
    if (room === null) return refuse("notInRoom");
    if (room.levelChanging) return refuse("busy");
    if (room.members.length + this.countIn(room) >= maxPlayers(room)) return refuse("full");
    const player: FakePlayer = {
      playerId,
      accountId: primary.accountId,
      displayName: `${primary.displayName} (P${slot + 1})`,
      room,
      netId: 0,
    };
    player.netId = room.spawn({ ownerPlayerId: playerId, transform: null });
    const spawn = room.spawnPoint;
    if (spawn !== null) room.move(player.netId, spawn);
    const seat: GuestSeat = { slot, primary, player };
    seats.set(slot, seat);
    this.#byPrimary.set(primary.playerId, seats);
    this.#byGuest.set(playerId, seat);
    return {
      type: "LocalPlayerAdded",
      data: {
        requestId,
        slot,
        playerId,
        playerNetId: player.netId,
        spawn: spawn === null ? null : { ...spawn },
      },
    };
  }

  /** Removes the seat of `slot` (nothing when it has none). */
  remove(primary: FakePlayer, slot: number): void {
    const seat = this.#byPrimary.get(primary.playerId)?.get(slot);
    if (seat !== undefined) this.#drop(seat);
  }

  /** Removes every seat of `primary` (it left or changed its Room, or its session ended). */
  removeAll(primary: FakePlayer): void {
    for (const seat of [...(this.#byPrimary.get(primary.playerId)?.values() ?? [])]) {
      this.#drop(seat);
    }
  }

  /** Removes every seat in `room` (its Level changes). */
  removeIn(room: FakeRoom): void {
    for (const seat of [...this.#byGuest.values()]) {
      if (seat.player.room === room) this.#drop(seat);
    }
  }

  #drop(seat: GuestSeat): void {
    seat.player.room?.leave(seat.player);
    this.#byPrimary.get(seat.primary.playerId)?.delete(seat.slot);
    this.#byGuest.delete(seat.player.playerId);
  }
}
