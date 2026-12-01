/**
 * `makeNetworkedLocal` (M10 §12.3): hands a held or bound networked Level or Edit Layer Entity
 * back to local simulation outside the Room's flow, for the editor's Edit State. Its remote record
 * lets go of it, so replication holds and binds it again at its next Tick.
 *
 * @module
 */

import type { Entity, World } from "@toyart/core";
import { bodyOf, makeLocal, unbindRemote } from "./networked_entities.ts";
import { replicationStateOf } from "./replication_state.ts";

/**
 * Makes a networked Entity local: the body kind it had before it was held or bound comes back
 * (`netRemote.restoreKind`), and `netRemote` and `netEntity` are removed, the way leaving the Room
 * does. A remote record bound to it is unbound, so replication binds it again at its next Tick
 * (for example when a Test Run starts). Without the `net` Plugin only the Components change.
 * Structural changes wait for the next flush inside a phase.
 */
export function makeNetworkedLocal(world: World, entity: Entity): void {
  const state = replicationStateOf(world);
  if (state !== undefined) {
    const record = state.remotesByEntity.get(entity.id);
    if (record !== undefined) unbindRemote(world, state, record);
    if (entity.netRemote !== undefined || state.remoteKinds.has(entity.id)) {
      makeLocal(world, state, entity);
    }
  } else if (entity.netRemote !== undefined) {
    const body = bodyOf(entity);
    const restoreKind = entity.netRemote.restoreKind;
    if (restoreKind !== "" && body !== undefined) body.kind = restoreKind;
    world.remove(entity, "netRemote");
  }
  if (entity.netEntity !== undefined) world.remove(entity, "netEntity");
}
