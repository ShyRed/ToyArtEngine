/**
 * The public replication API of `@toyart/net` (M09 contract §6, §10), re-exported by `mod.ts`.
 * Stream C2 adds the replication Plugin, Components and Resources here.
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
