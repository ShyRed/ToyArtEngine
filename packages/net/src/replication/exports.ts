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
// M10 §5.1, §12.3: the authored networked Component, the Edit Layer marker and their Plugin.
export {
  EditPlaced,
  netSchemaPlugin,
  Networked,
  type NetworkedSimulation,
} from "./networked_component.ts";
export { makeNetworkedLocal } from "./networked_local.ts";
export { ownershipOf } from "./ownership_of.ts";
export { createReplicationPlugin } from "./replication_plugin.ts";
export { MAX_OWNED_PER_UPDATE } from "./owned_updates.ts";
export { replicationOf } from "./replication_view.ts";
// M10 §12.3: Entity message handlers (run inside net.receive).
export { onEntityMessage } from "./entity_messages.ts";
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
