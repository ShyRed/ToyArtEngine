/**
 * The server-validated pickup (M16 contract §5, §18.3; GPK-12): the optimistic `PickUp` call and
 * System `kitPickups.news` (preTick), which applies what arrived in Frame code at the next Tick
 * (§3.3): a confirmed pickup emits `itemCollected { confirmed: true }` (the server despawns the
 * Entity); a rejection (TAE8966 gone, TAE8967 too far, TAE8935 full, TAE8968 not collectible)
 * shows the Entity again back at its home position, emits `itemRejected`, shows the localized
 * error as a toast and waits {@link PICKUP_RETRY_S} before the Entity can be collected again. Another
 * Player's `ItemPickedUp` plays the collectible's VFX and SFX here before replication despawns it.
 *
 * @module
 */

import { defineSystem, type EntityId, isToyArtError, timer, type World } from "@toyart/core";
import { GameActionError, ItemPickedUp, PickUp } from "@toyart/net";
import type { LocalPlayerSlot } from "@toyart/input";
import type { GameBase } from "../../game.ts";
import { playKitSfx, playKitVfx } from "../combat/kit_feedback.ts";
import { showCollectible } from "./collectible_visibility.ts";
import { type PickupsRuntime, pickupsRuntimeOf } from "./pickups_state.ts";

/** After a refused pickup, the collectible is not collected again for this long (s, TUNED). */
export const PICKUP_RETRY_S = 1;

/** Calls `PickUp` for the Local Player driving `actor`; the answer arrives as news. */
export function sendPickUp(
  game: GameBase,
  runtime: PickupsRuntime,
  entity: EntityId,
  actor: EntityId,
  netId: number,
  slot: number,
): void {
  game.actions.call(PickUp, { netId }, { player: slot as LocalPlayerSlot }).then(
    () => runtime.news.push({ kind: "confirmed", entity, actor }),
    (error: unknown) =>
      runtime.news.push({
        kind: "rejected",
        entity,
        actor,
        code: errorCode(error),
        text: error instanceof GameActionError ? game.actions.localize(error) : errorCode(error),
      }),
  );
}

/** The Game error code of a rejection (TAE8966 ...), else the engine error's code. */
function errorCode(error: unknown): string {
  if (error instanceof GameActionError) return error.gameError.code;
  if (isToyArtError(error)) return error.code;
  return "TAE8112";
}

/** System `kitPickups.news`. */
export const pickupNewsSystem = defineSystem({
  phase: "preTick",
  doc:
    "Applies PickUp answers and ItemPickedUp events that arrived since the last Tick: confirm, roll back with a toast, or play another Player's pickup VFX.",
  run(world) {
    const runtime = pickupsRuntimeOf(world);
    const game = runtime.subscriptions.sync(world, (linked) => [
      linked.actions.onEvent(ItemPickedUp, (event) => {
        runtime.news.push({
          kind: "pickedUpElsewhere",
          netId: event.netId,
          playerId: event.playerId,
        });
      }),
    ]);
    if (runtime.news.length === 0) return;
    for (let i = 0; i < runtime.news.length; i++) {
      const news = runtime.news[i];
      if (news.kind === "pickedUpElsewhere") {
        if (game === null || !isThisConnection(game, news.playerId)) {
          playElsewhere(world, news.netId);
        }
        continue;
      }
      const record = runtime.records.get(news.entity);
      const item = record?.item ?? "";
      const count = record?.count ?? 1;
      if (news.kind === "confirmed") {
        // Stays hidden (and is not collected again) until replication despawns it.
        if (world.get(news.entity) === undefined) runtime.records.delete(news.entity);
        else runtime.awaitingDespawn.push(news.entity);
        world.events.emit("itemCollected", {
          entity: news.entity,
          actor: news.actor,
          item,
          count,
          confirmed: true,
        });
        continue;
      }
      const entity = world.get(news.entity);
      if (entity !== undefined && record !== undefined) {
        showCollectible(world, entity, record);
        // The magnet may have moved it: back to where the server has it, and no new PickUp for
        // a moment (a refusal repeated every round trip would toast every round trip).
        const position = entity.transform?.position;
        if (position !== undefined) {
          position.x = record.home.x;
          position.y = record.home.y;
          position.z = record.home.z;
        }
        record.retryTick = timer.start(world.resource("time"), PICKUP_RETRY_S);
      }
      world.events.emit("itemRejected", {
        entity: news.entity,
        actor: news.actor,
        item,
        code: news.code,
      });
      game?.ui.toasts.show({ text: news.text, kind: "warning" });
    }
    runtime.news.length = 0;
  },
});

/** Plays the VFX and SFX of the collectible with `netId` (another Player picked it up). */
function playElsewhere(world: World, netId: number): void {
  const entities = world.entities;
  for (let i = 0; i < entities.length; i++) {
    const entity = entities[i];
    const data = entity.collectible;
    if (data === undefined || entity.netEntity?.netId !== netId) continue;
    const position = entity.transform?.position;
    if (position === undefined) return;
    playKitVfx(world, data.vfx, position);
    playKitSfx(world, data.sfx, position);
    return;
  }
}

/**
 * True when `playerId` is one of this connection's Players: the primary Player or a Local Player's
 * guest seat (M20). Their pickups already played their effects optimistically in `collect`.
 */
function isThisConnection(game: GameBase, playerId: number): boolean {
  if (playerId === game.room.playerId) return true;
  for (const seat of game.room.localPlayers.values()) if (seat === playerId) return true;
  return false;
}
