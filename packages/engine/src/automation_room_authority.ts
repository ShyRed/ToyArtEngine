/**
 * Automation additions of M10 (contract §13.5): `__toyart.room` gains invite links, Level changes,
 * ownership by Stable ID, the inventory, the Level flow, the Game World id and raw Game Actions.
 * Everything that crosses it is JSON. Like all of `window.__toyart`, it exists only in dev and
 * automation builds.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";
import { type InventorySlot, replicationOf } from "@toyart/net";
import type { AutomationHost } from "./automation.ts";
import type { LevelFlowState } from "./net/room_extras.ts";
import { engineErrors } from "./engine_errors.ts";

/** The M10 members of `__toyart.room`. */
export interface RoomAuthorityAutomation {
  /** `game.room.inviteLink()`: `<origin><path>#join=CODE`, or null outside a Room. */
  inviteLink(): string | null;
  /** `game.room.changeLevel(level)` (the built-in `ChangeLevel`). */
  changeLevel(level: string): Promise<void>;
  /** The Owner (a Player id, 0 for the server) of the replicated Entity with this Stable ID, or null. */
  ownerOf(stableId: string): number | null;
  /** `game.room.requestOwnership` of the Entity whose `uid` is `stableId`; resolves true when granted. */
  requestOwnership(stableId: string): Promise<boolean>;
  /** `game.room.releaseOwnership` of the Entity whose `uid` is `stableId`. */
  releaseOwnership(stableId: string): Promise<void>;
  /** JSON copy of `game.room.inventory.slots`. */
  inventory(): InventorySlot[];
  /** `game.room.levelFlow`. */
  levelFlow(): LevelFlowState;
  /** `game.room.worldId`. */
  worldId(): string | null;
  /**
   * Calls the Game Action `tag` with an encoded payload (base64 of its MessagePack array); resolves
   * with the result payload in base64. Rejections are those of `game.actions.call`.
   */
  callAction(tag: number, payloadBase64: string): Promise<string>;
}

/** Builds the M10 members of `__toyart.room` for the Game behind `host`. */
export function createRoomAuthorityAutomation(host: AutomationHost): RoomAuthorityAutomation {
  const { game } = host;
  const site = (name: string) => {
    host.assertUsable(`__toyart.room.${name}()`);
  };
  /** The live Entity whose `uid` is `stableId`; TAE9005 when none is. */
  const entityOf = (stableId: string, name: string): EntityId => {
    site(name);
    for (const entity of game.world.entities) {
      if (entity.uid?.value === stableId) return entity.id;
    }
    throw engineErrors.unknownEntity({
      method: `__toyart.room.${name} of uid "${stableId}"`,
      entity: 0,
    });
  };
  const run = <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return work();
    } catch (error) {
      return Promise.reject(error);
    }
  };
  return {
    inviteLink() {
      site("inviteLink");
      return game.room.inviteLink();
    },
    changeLevel(level) {
      return run(() => {
        site("changeLevel");
        return game.room.changeLevel(level);
      });
    },
    ownerOf(stableId) {
      site("ownerOf");
      const view = replicationOf(game.world);
      if (view === null) return null;
      const info = view.entities().find((entry) => entry.stableId === stableId);
      return info === undefined ? null : info.owner;
    },
    requestOwnership(stableId) {
      return run(() => game.room.requestOwnership(entityOf(stableId, "requestOwnership")));
    },
    releaseOwnership(stableId) {
      return run(() => game.room.releaseOwnership(entityOf(stableId, "releaseOwnership")));
    },
    inventory() {
      site("inventory");
      return game.room.inventory.slots.map((slot) => ({ itemId: slot.itemId, count: slot.count }));
    },
    levelFlow() {
      site("levelFlow");
      const flow = game.room.levelFlow;
      return { phase: flow.phase, changeId: flow.changeId };
    },
    worldId() {
      site("worldId");
      return game.room.worldId;
    },
    callAction(tag, payloadBase64) {
      return run(async () => {
        site("callAction");
        // Loaded on use: the raw codec stays out of the eager chunk of production builds.
        const { fromBase64, rawGameAction, toBase64 } = await import("./automation_raw_action.ts");
        const result = await game.actions.call(rawGameAction(tag), {
          bytes: fromBase64(payloadBase64),
        });
        return toBase64(result.bytes);
      });
    },
  };
}
