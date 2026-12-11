/**
 * `replicationOf` (M09 contract §10.2): the read-only {@link ReplicationView} of a World's
 * replication state for engine glue, the diagnostics overlay and automation. Since M10 it lists
 * every owned Entity (the Player Character first) and every remote record, bound or not.
 *
 * @module
 */

import type { World } from "@toyart/core";
import { type ReplicationState, replicationStateOf } from "./replication_state.ts";
import type { ReplicatedEntityInfo, ReplicationView } from "./replication_types.ts";

/** The replication state of a World (for engine glue, overlay and automation), or null. */
export function replicationOf(world: World): ReplicationView | null {
  const state = replicationStateOf(world);
  return state === undefined ? null : createView(world, state);
}

function createView(world: World, state: ReplicationState): ReplicationView {
  return {
    get ownedNetIds() {
      return state.ownedNetIds;
    },
    get remoteCount() {
      return state.remotes.size;
    },
    get snapshotsApplied() {
      return state.snapshotsApplied;
    },
    get roomEntries() {
      return state.roomEntries;
    },
    get snapshotsSinceRoomEntry() {
      return state.snapshotsSinceRoomEntry;
    },
    entities(): readonly ReplicatedEntityInfo[] {
      const result: ReplicatedEntityInfo[] = [];
      for (const netId of state.ownedNetIds) {
        const owned = state.owned.get(netId)!;
        const live = owned.entity === null ? undefined : world.get(owned.entity);
        const transform = live?.transform;
        result.push({
          netId: owned.netId,
          owner: owned.ownerPlayerId,
          remote: false,
          stableId: owned.stableId,
          entity: live === undefined ? null : live.id,
          level: state.options.currentLevel(world),
          position: { ...(transform?.position ?? owned.lastPosition) },
          rotation: { ...(transform?.rotation ?? { x: 0, y: 0, z: 0, w: 1 }) },
        });
      }
      for (const record of state.remotes.values()) {
        const transform = record.entity === null ? undefined : world.get(record.entity)?.transform;
        result.push({
          netId: record.netId,
          owner: record.owner,
          remote: true,
          stableId: record.stableId,
          entity: record.entity,
          level: record.level,
          position: { ...(transform?.position ?? record.position) },
          rotation: { ...(transform?.rotation ?? record.rotation) },
        });
      }
      return result;
    },
  };
}
