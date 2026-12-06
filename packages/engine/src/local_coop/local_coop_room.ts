/**
 * Local Players in a Room (M20 contract §11.5, ADR 0102; lazy): Local Players 1–3 join the primary
 * Player's Room as guest seats of this connection. Every Frame (`engine.localCoopUi`) the seats
 * are reconciled with the joined slots through `RealtimeClient.localPlayers`:
 *
 * - while the client is in a Room and no Level change runs, every joined slot 1–3 without a seat
 *   (and no request in flight) sends `AddLocalPlayer`; the seats are cleared on `RoomJoined`,
 *   `RoomLeft` and `LevelChange`, so this also seats them again after a join and each
 *   `LevelStart`. The replication glue binds the slot's Character to the seat's `netEntity` (the
 *   realtime glue's `findLocalPlayerCharacter`).
 * - a seat whose slot is no longer joined (a leave, or a resumed seat of a Player who left while
 *   the connection was down) is removed with `RemoveLocalPlayer`.
 * - `LocalPlayerRefused` (TAE8007, logged at info by the client) with reason `full` or
 *   `notInRoom` makes that Local Player leave again and shows the toast `coop.roomFull` or
 *   `coop.notInRoom`; `busy` (a Level change) and failed requests (TAE8104, TAE8111) are tried
 *   again after {@link SEAT_RETRY_FRAMES} Frames.
 *
 * @module
 */

import { isToyArtError, type World } from "@toyart/core";
import type { LocalPlayerSlot } from "@toyart/input";
import type { RealtimeClient } from "@toyart/net";

/** Frames to wait before a failed or `busy` seat request is sent again. TUNED. */
export const SEAT_RETRY_FRAMES = 60;

/** The guest seats of one World's Local Players. */
export class LocalCoopRoom {
  readonly #world: World;
  readonly #client: () => RealtimeClient | null;
  readonly #inFlight = new Set<number>();
  /** Frame number before which a slot's seat request is not sent again. */
  readonly #retryAt = new Map<number, number>();

  /** `client` returns the Game's realtime client while it is usable (null offline or without one). */
  constructor(world: World, client: () => RealtimeClient | null) {
    this.#world = world;
    this.#client = client;
  }

  /** Reconciles the guest seats with the joined Local Players (once per Frame). */
  frame(): void {
    const client = this.#client();
    if (client === null || client.status !== "connected" || client.room === null) return;
    if (client.levelFlow.phase !== "idle") return;
    const localPlayers = this.#world.resource("localPlayers");
    const seats = client.localPlayers;
    for (const slot of seats.seats.keys()) {
      if (localPlayers.player(slot) === null) seats.remove(slot);
    }
    const frame = this.#world.resource("time").frame;
    for (const player of localPlayers.players) {
      const slot = player.slot;
      if (slot === 0 || seats.seats.has(slot) || this.#inFlight.has(slot)) continue;
      if (seats.pendingSlots.has(slot) || frame < (this.#retryAt.get(slot) ?? 0)) continue;
      this.#add(client, slot);
    }
  }

  #add(client: RealtimeClient, slot: LocalPlayerSlot): void {
    this.#inFlight.add(slot);
    client.localPlayers.add(slot).then(
      () => {
        this.#inFlight.delete(slot);
        this.#retryAt.delete(slot);
      },
      (error: unknown) => {
        this.#inFlight.delete(slot);
        const reason = isToyArtError(error, "TAE8007") ? String(error.details.reason) : "";
        if (reason === "full" || reason === "notInRoom") {
          this.#refused(slot, reason);
          return;
        }
        this.#retryAt.set(slot, this.#world.resource("time").frame + SEAT_RETRY_FRAMES);
      },
    );
  }

  /** The Local Player leaves again and a toast says why. */
  #refused(slot: LocalPlayerSlot, reason: "full" | "notInRoom"): void {
    const localPlayers = this.#world.resource("localPlayers");
    if (localPlayers.player(slot) !== null) localPlayers.leave(slot);
    const ui = this.#world.resource("ui");
    ui.toasts.show({
      key: reason === "full" ? "coop.roomFull" : "coop.notInRoom",
      args: { n: slot + 1 },
    });
  }
}
