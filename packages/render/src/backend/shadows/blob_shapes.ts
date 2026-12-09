/**
 * The shaped blob mesh (REN-37; M21 contract §8.2): one `InstancedMesh` of a unit quad whose
 * per-instance `blobShape` attribute `(kind, aspect, softness)` selects a disc, oval or capsule
 * falloff and how soft it is, so blob shadows and contact-AO decals share one graph and one draw
 * on every Quality Preset. The falloff mirrors `blobShapeFalloff` (`shadows/blob_shape_params.ts`).
 *
 * Coloured `palette.shadowTint` (the shared `shadowTint` uniform), transparent, no depth write,
 * polygon offset −1/−1, no fog; per-instance alpha capped by the `low` clamp (M03 §7.4). Instances
 * are written with {@link writeBlobInstance}, allocation-free.
 *
 * @module
 */

import { BLOB_INNER_EDGE } from "../../shadows/blob_shape_params.ts";
import {
  type InstancedBufferAttribute,
  type InstancedMesh,
  toyThree,
} from "../materials/toy_three.ts";
import { KEEPS_FLOOR_BELOW } from "../materials/toy_lighting_model.ts";
import type { ToySharedUniforms } from "../materials/toy_uniforms.ts";
import type { BufferGeometry, ThreeModule, TslNode, TslUniform } from "../three_types.ts";

/** Most blob shadows and contact-AO decals drawn at once (the instance buffers are sized once). */
export const BLOB_CAPACITY = 1024;
/** The per-instance alpha attribute. */
export const BLOB_ALPHA_ATTRIBUTE = "blobAlpha";
/** The per-instance shape attribute: kind, aspect (≥ 1), softness. */
export const BLOB_SHAPE_ATTRIBUTE = "blobShape";

/** The blob mesh and its instance buffers. */
export interface BlobMesh {
  readonly mesh: InstancedMesh;
  readonly alpha: InstancedBufferAttribute;
  readonly shape: InstancedBufferAttribute;
  /** The alpha cap uniform (1, or `1 − minBrightness` without a floor channel). */
  readonly alphaCap: TslUniform<number>;
}

/** `THREE.PlaneGeometry` (three 0.187's `three/webgpu`). */
type PlaneGeometryConstructor = new (width: number, height: number) => BufferGeometry;

/** Builds the blob mesh (setup and Quality switches never rebuild it). */
export function createBlobMesh(three: ThreeModule, shared: ToySharedUniforms): BlobMesh {
  const toy = toyThree(three);
  const tsl = three.TSL;
  const alphaCap = tsl.uniform(1);
  const Plane = (three as unknown as { PlaneGeometry: PlaneGeometryConstructor }).PlaneGeometry;
  const geometry = new Plane(1, 1).rotateX(-Math.PI / 2);
  const alpha = new toy.InstancedBufferAttribute(new Float32Array(BLOB_CAPACITY), 1);
  alpha.setUsage(three.DynamicDrawUsage);
  const shape = new toy.InstancedBufferAttribute(new Float32Array(BLOB_CAPACITY * 3), 3);
  shape.setUsage(three.DynamicDrawUsage);
  geometry.setAttribute(BLOB_ALPHA_ATTRIBUTE, alpha);
  geometry.setAttribute(BLOB_SHAPE_ATTRIBUTE, shape);
  const material = new toy.MeshBasicNodeMaterial();
  material.name = "toyart:blobShadow";
  material.transparent = true;
  material.depthWrite = false;
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  material.polygonOffsetUnits = -1;
  material.fog = false;
  material.colorNode = shared.shadowTint;
  material.userData[KEEPS_FLOOR_BELOW] = true; // the floor MRT keeps the surface's floor (§7.4)
  material.opacityNode = tsl.attribute(BLOB_ALPHA_ATTRIBUTE, "float").min(alphaCap).mul(
    shapeFalloff(three),
  );
  const mesh = new toy.InstancedMesh(geometry, material, BLOB_CAPACITY);
  mesh.name = "toyart:blobShadows";
  mesh.instanceMatrix.setUsage(three.DynamicDrawUsage);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.count = 0;
  return { mesh, alpha, shape, alphaCap };
}

/**
 * The falloff of one instance (see `blobShapeFalloff`): `p = (uv − 0.5) · 2`; round shapes use
 * `|p|`, capsules the distance to the segment `±(aspect − 1)` along X in short-radius units; then
 * `1 − smoothstep(0.2 · (1 − softness), 1, d)`.
 */
function shapeFalloff(three: ThreeModule): TslNode {
  const { abs, attribute, length, max, select, smoothstep, uv, vec2 } = three.TSL;
  const shape = attribute(BLOB_SHAPE_ATTRIBUTE, "vec3");
  const kind = shape.x;
  const aspect = shape.y;
  const softness = shape.z;
  const p = uv().sub(0.5).mul(2);
  const capsuleX = max(abs(p.x.mul(aspect)).sub(aspect.sub(1)), 0);
  const capsule = length(vec2(capsuleX, p.y));
  const round = length(p);
  const distance = select(kind.greaterThan(0.5), capsule, round);
  const inner = softness.oneMinus().mul(BLOB_INNER_EDGE);
  return smoothstep(inner, 1, distance).oneMinus();
}

/**
 * One instance's values: a quad at `(x, y, z)` (origin-relative), turned by `yaw` about +Y (cosine
 * and sine), `2 · radiusX` wide along its local X and `2 · radiusZ` deep, with its alpha and shape
 * `(kind, aspect, softness)`. A reusable record: passed as eleven call arguments, the doubles would
 * be boxed whenever the call is not inlined, an allocation per blob per Frame (M21 I7).
 */
export interface BlobInstance {
  x: number;
  y: number;
  z: number;
  cosYaw: number;
  sinYaw: number;
  radiusX: number;
  radiusZ: number;
  alpha: number;
  kind: number;
  aspect: number;
  softness: number;
}

/** A fresh instance record (setup only). */
export function createBlobInstance(): BlobInstance {
  return {
    x: 0,
    y: 0,
    z: 0,
    cosYaw: 1,
    sinYaw: 0,
    radiusX: 0,
    radiusZ: 0,
    alpha: 0,
    kind: 0,
    aspect: 1,
    softness: 0,
  };
}

/** Writes instance `index` from `instance` ({@link BlobInstance}). Allocation-free. */
export function writeBlobInstance(
  blobs: BlobMesh,
  index: number,
  instance: Readonly<BlobInstance>,
): void {
  const { x, y, z, cosYaw, sinYaw } = instance;
  const matrices = blobs.mesh.instanceMatrix.array;
  const m = index * 16;
  const width = 2 * instance.radiusX;
  const depth = 2 * instance.radiusZ;
  // Column-major R_y(yaw) · S(width, 1, depth).
  matrices[m] = cosYaw * width;
  matrices[m + 1] = 0;
  matrices[m + 2] = -sinYaw * width;
  matrices[m + 3] = 0;
  matrices[m + 4] = 0;
  matrices[m + 5] = 1;
  matrices[m + 6] = 0;
  matrices[m + 7] = 0;
  matrices[m + 8] = sinYaw * depth;
  matrices[m + 9] = 0;
  matrices[m + 10] = cosYaw * depth;
  matrices[m + 11] = 0;
  matrices[m + 12] = x;
  matrices[m + 13] = y;
  matrices[m + 14] = z;
  matrices[m + 15] = 1;
  blobs.alpha.array[index] = instance.alpha;
  const shapes = blobs.shape.array;
  shapes[index * 3] = instance.kind;
  shapes[index * 3 + 1] = instance.aspect;
  shapes[index * 3 + 2] = instance.softness;
}

/** Marks the written instances for upload and sets the draw count. */
export function commitBlobInstances(blobs: BlobMesh, count: number): void {
  blobs.mesh.count = count;
  blobs.mesh.instanceMatrix.needsUpdate = true;
  blobs.alpha.needsUpdate = true;
  blobs.shape.needsUpdate = true;
}

/** Removes the blob mesh from its parent and frees its geometry and material. */
export function disposeBlobMesh(blobs: BlobMesh): void {
  blobs.mesh.removeFromParent();
  blobs.mesh.geometry.dispose();
  blobs.mesh.material.dispose();
  blobs.mesh.dispose();
}
