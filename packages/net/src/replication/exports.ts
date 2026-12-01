/**
 * The public replication API of `@toyart/net` (M09 contract §6, §10), re-exported by `mod.ts`:
 * quantization, and client replication (the `net` Plugin, `netEntity`, `netRemote`, `netTime`,
 * `replicationOf` and their types).
 *
 * @module
 */

export {
  dequantizePosition,
  dequantizeRotation,
  dequantizeVelocity,
  POSITION_UNIT_M,
  quantizePosition,
  quantizeRotation,
  quantizeVelocity,
  ROTATION_BITS,
} from "./quantize.ts";

// Client replication (M09 §10).
export { NetEntity, NetRemote, NetTime } from "./net_components.ts";
export { createReplicationPlugin } from "./replication_plugin.ts";
export { replicationOf } from "./replication_state.ts";
export {
  DEFAULT_REMOTE_STRIP,
  DEFAULT_REPLICATED,
  TELEPORT_HINT_DISTANCE_M,
} from "./replication_types.ts";
export type {
  RemoteSpawn,
  ReplicatedEntityInfo,
  ReplicationOptions,
  ReplicationView,
} from "./replication_types.ts";
