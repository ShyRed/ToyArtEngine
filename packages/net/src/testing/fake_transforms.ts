/**
 * Wire transforms for tests that place Entities on the fake realtime server (`FakeRoom.spawn`):
 * a World Position and rotation quantized as the replication sends them.
 *
 * Tests only.
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";
import type { NetTransform } from "../generated/protocol.g.ts";
import { quantizePosition, quantizeRotation } from "../replication/quantize.ts";

/** The wire transform of `position` and `rotation` (default identity) in Chunks of 64 m. */
export function netTransformAt(
  position: Vec3,
  rotation: Quat = { x: 0, y: 0, z: 0, w: 1 },
  chunkSizeMeters = 64,
): NetTransform {
  const out: NetTransform = { chunkX: 0, chunkZ: 0, x: 0, y: 0, z: 0, rotation: 0 };
  quantizePosition(position, chunkSizeMeters, out);
  out.rotation = quantizeRotation(rotation);
  return out;
}
