/**
 * Entity messages on the receiving side (M10 contract §6.5, §12.3, NET-26): `onEntityMessage`
 * registers a handler per message descriptor; `net.receive` runs the handlers for each
 * `EntityMessageDelivery` with the World, the bound Entity, the decoded payload and the sender.
 * Deliveries for Net Ids that are not bound to an Entity here are dropped; deliveries with an
 * unregistered tag are ignored (debug log). A message the client sends to an Entity it owns comes
 * back as a local delivery (`RealtimeClient.sendEntityMessage`) and runs here the same way.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import { decodePayload, type EntityMessageDescriptor } from "../game/descriptors.ts";
import type { EntityMessageDelivery } from "../generated/protocol.g.ts";
import {
  type EntityMessageEntry,
  type ReplicationState,
  replicationStateOf,
} from "./replication_state.ts";

/**
 * Runs `handler` inside `net.receive` for every delivered Entity message of this type. Returns the
 * unsubscribe function. Without the `net` Plugin (offline) it registers nothing and is never called.
 */
export function onEntityMessage<T>(
  world: World,
  message: EntityMessageDescriptor<T>,
  handler: (world: World, entity: EntityId, payload: T, fromPlayerId: number) => void,
): () => void {
  const state = replicationStateOf(world);
  if (state === undefined) return () => {};
  let entries = state.messageHandlers.get(message.tag);
  if (entries === undefined) {
    entries = new Set();
    state.messageHandlers.set(message.tag, entries);
  }
  const entry: EntityMessageEntry = {
    message: message as EntityMessageDescriptor<unknown>,
    handler: handler as EntityMessageEntry["handler"],
  };
  entries.add(entry);
  return () => void entries.delete(entry);
}

/** Runs the handlers of one delivery (`net.receive`). */
export function deliverEntityMessage(
  world: World,
  state: ReplicationState,
  delivery: EntityMessageDelivery,
): void {
  const entries = state.messageHandlers.get(delivery.messageTag);
  if (entries === undefined || entries.size === 0) {
    state.log.debug(`Entity message with unregistered tag ${delivery.messageTag} ignored`);
    return;
  }
  const entity = boundEntity(world, state, delivery.netId);
  if (entity === null) {
    state.log.debug(`Entity message for unbound net id ${delivery.netId} dropped`);
    return;
  }
  for (const entry of [...entries]) {
    let payload: unknown;
    try {
      payload = decodePayload(entry.message.payload, delivery.payload, entry.message.name);
    } catch (error) {
      state.log.error(`the ${entry.message.name} Entity message was not delivered`, error);
      continue;
    }
    try {
      entry.handler(world, entity, payload, delivery.fromPlayerId);
    } catch (error) {
      state.log.error(`a ${entry.message.name} Entity message handler threw`, error);
    }
  }
}

/** The live Entity bound to `netId` (owned or remote), or null. */
function boundEntity(world: World, state: ReplicationState, netId: number): EntityId | null {
  const id = state.owned.get(netId)?.entity ?? state.remotes.get(netId)?.entity ?? null;
  return id !== null && world.get(id) !== undefined ? id : null;
}
