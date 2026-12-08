/**
 * `MeshData` → three.js geometry (M11 contract §11.2), the thin three.js side of generated content.
 *
 * - A {@link GeneratedPartGeometry} holds one part's shared attributes: `position`, `normal`, `uv`
 *   and the index use the worker's arrays without copying; `color` (vec3, linear) is computed
 *   from the Palette Vector by `palette_colors.ts` in apply slices; `sway` (float) comes from
 *   `MeshData.sway`; `toyDetail` (vec4) is `MeshData.detail` (M21 §10); `outlineNormal` is the
 *   `normal` attribute itself (M03 attribute set rule).
 * - {@link drawGeometry} gives each draw (an instanced batch or a static batch mesh) its own
 *   `BufferGeometry` over those shared attributes, so per-instance attributes never clash and a
 *   recolor of the shared `color` attribute reaches every draw of the part. Instanced draws leave
 *   out `uv`, `outlineNormal` and `toyDetail` so all instanced batches share their programs.
 * - A part's bounding sphere is the sphere around its axis-aligned box, accumulated in the same
 *   apply slices that write its colors ({@link accumulatePartBounds}); every draw geometry gets a
 *   copy. Computing it per draw (`computeBoundingSphere`) walked every vertex of the part again on
 *   the main thread whenever a batch was created.
 *
 * @module
 */

import { MATERIAL_FAMILIES, type MaterialFamilyId } from "@toyart/style";
import { getLogger } from "@toyart/core";
import type { MeshData } from "@toyart/procgen";
import type { BufferAttribute, ThreeModule } from "../three_types.ts";
import type { ExtraBufferGeometry } from "../particles/three_extras.ts";
import { withExtras } from "../particles/three_extras.ts";
import type { ColorResolver } from "../color_resolver.ts";
import { PaletteSlotTable } from "./palette_colors.ts";
import { GENERATED_SWAY_ATTRIBUTE } from "./generated_vertex.ts";
import { neutralToyDetail, TOY_DETAIL_ATTRIBUTE } from "../materials/toy_attributes.ts";

/** The family a part with an unknown Material Family renders as (warned once per name). */
export const FALLBACK_GENERATED_FAMILY: MaterialFamilyId = "clay";

/** One generated part's shared attributes and colors (see the module doc). */
export interface GeneratedPartGeometry {
  readonly part: MeshData;
  readonly family: MaterialFamilyId;
  readonly palette: PaletteSlotTable;
  /** Linear-sRGB vertex colors (3 per vertex), filled by apply slices. */
  readonly colors: Float32Array;
  readonly attributes: {
    readonly position: BufferAttribute;
    readonly normal: BufferAttribute;
    readonly uv: BufferAttribute;
    readonly color: BufferAttribute;
    readonly sway: BufferAttribute;
    /** Mesh detail, 4 per vertex (M21 §10). */
    readonly detail: BufferAttribute;
    readonly index: BufferAttribute;
  };
  /** Vertices of the part. */
  readonly vertexCount: number;
  /** Box of the vertices accumulated so far: min xyz, max xyz ({@link accumulatePartBounds}). */
  readonly box: Float64Array;
  /** The sphere around `box` once every vertex is in it; null before. */
  boundingSphere: PartSphere | null;
}

/** `THREE.Sphere` as the draw geometries use it (copied per geometry). */
export interface PartSphere {
  readonly radius: number;
  clone(): PartSphere;
}

/** The three.js constructors this file uses (all exported by `three/webgpu`). */
interface GeometryThree {
  readonly BufferAttribute: new (
    array: Float32Array | Uint32Array,
    itemSize: number,
  ) => BufferAttribute;
  readonly Vector3: new (x: number, y: number, z: number) => unknown;
  readonly Sphere: new (center: unknown, radius: number) => PartSphere;
}

const warnedFamilies = new Set<string>();

/** A Material Family id for a part's `family` (unknown names warn once and use clay). */
export function generatedFamily(family: string): MaterialFamilyId {
  if ((MATERIAL_FAMILIES as readonly string[]).includes(family)) return family as MaterialFamilyId;
  if (!warnedFamilies.has(family)) {
    warnedFamilies.add(family);
    getLogger("render").warn(
      `Generated mesh part has unknown Material Family "${family}"; drawing it as ${FALLBACK_GENERATED_FAMILY}.`,
    );
  }
  return FALLBACK_GENERATED_FAMILY;
}

/** Wraps one part's arrays as shared attributes; colors start at 0 until applied. */
export function createGeneratedPartGeometry(
  three: ThreeModule,
  part: MeshData,
  colors: ColorResolver,
): GeneratedPartGeometry {
  const T = three as unknown as GeometryThree;
  const vertexCount = part.positions.length / 3;
  const colorArray = new Float32Array(vertexCount * 3);
  return {
    part,
    family: generatedFamily(part.family),
    palette: new PaletteSlotTable(part.slots, colors),
    colors: colorArray,
    attributes: {
      position: new T.BufferAttribute(part.positions, 3),
      normal: new T.BufferAttribute(part.normals, 3),
      uv: new T.BufferAttribute(part.uvs, 2),
      color: new T.BufferAttribute(colorArray, 3),
      sway: new T.BufferAttribute(part.sway, 1),
      // Results cached before M21 have no detail: neutral.
      detail: new T.BufferAttribute(part.detail ?? neutralToyDetail(vertexCount), 4),
      index: new T.BufferAttribute(part.indices, 1),
    },
    vertexCount,
    box: Float64Array.of(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity),
    boundingSphere: null,
  };
}

/**
 * Grows the part's box by vertices `[start, end)` (an apply slice, next to their colors); once
 * `end` is the vertex count, sets the bounding sphere around the box. Nothing once it is set.
 */
export function accumulatePartBounds(
  three: ThreeModule,
  shared: GeneratedPartGeometry,
  start: number,
  end: number,
): void {
  if (shared.boundingSphere !== null) return;
  const positions = shared.part.positions;
  const box = shared.box;
  let minX = box[0], minY = box[1], minZ = box[2];
  let maxX = box[3], maxY = box[4], maxZ = box[5];
  for (let offset = start * 3; offset < end * 3; offset += 3) {
    const x = positions[offset], y = positions[offset + 1], z = positions[offset + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  box[0] = minX;
  box[1] = minY;
  box[2] = minZ;
  box[3] = maxX;
  box[4] = maxY;
  box[5] = maxZ;
  if (end < shared.vertexCount) return;
  const T = three as unknown as GeometryThree;
  if (shared.vertexCount === 0) {
    shared.boundingSphere = new T.Sphere(new T.Vector3(0, 0, 0), 0);
    return;
  }
  const center = new T.Vector3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
  shared.boundingSphere = new T.Sphere(
    center,
    Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2,
  );
}

/** The part's bounding sphere (accumulated over every vertex now if the slices have not yet). */
export function partBoundingSphere(three: ThreeModule, shared: GeneratedPartGeometry): PartSphere {
  accumulatePartBounds(three, shared, 0, shared.vertexCount);
  return shared.boundingSphere!;
}

/**
 * Shared attributes an instanced draw leaves out: the instanced graphs read none of them, and three.js
 * shares one node build between instanced meshes only while the geometry's attributes plus the
 * instance matrix fit in 8 vertex buffers (`canReferenceInstanceData`, three 0.187). With them
 * (6 shared + 3 per-instance + the matrix) every batch built its own programs: a distinct shader
 * per instance count, compiled on the main thread when the batch first drew.
 *
 * - Implementation note (Seed): `toyDetail` (M21 §10) is left out of instanced draws for the same
 *   reason; the detail of instanced decor reaches the material another way (stream S: packing
 *   it into a free channel, or reading it only on non-instanced draws).
 */
export const INSTANCED_OMITTED_ATTRIBUTES: readonly string[] = [
  "uv",
  "outlineNormal",
  TOY_DETAIL_ATTRIBUTE,
];

/** Most vertex buffers three.js binds per draw while instanced meshes share builds. */
export const MAX_SHARED_BUILD_VERTEX_BUFFERS = 8;

/**
 * A new geometry over a part's shared attributes (one per draw). An `instanced` draw leaves out
 * {@link INSTANCED_OMITTED_ATTRIBUTES}.
 */
export function drawGeometry(
  three: ThreeModule,
  shared: GeneratedPartGeometry,
  instanced = false,
): ExtraBufferGeometry {
  const geometry = new (withExtras(three).BufferGeometry)();
  const a = shared.attributes;
  geometry.setAttribute("position", a.position);
  geometry.setAttribute("normal", a.normal);
  if (!instanced) {
    geometry.setAttribute("outlineNormal", a.normal);
    geometry.setAttribute("uv", a.uv);
    geometry.setAttribute(TOY_DETAIL_ATTRIBUTE, a.detail);
  }
  geometry.setAttribute("color", a.color);
  geometry.setAttribute(GENERATED_SWAY_ATTRIBUTE, a.sway);
  (geometry as unknown as { setIndex(index: BufferAttribute): void }).setIndex(a.index);
  geometry.boundingSphere = partBoundingSphere(three, shared).clone();
  return geometry;
}

/** The names of a draw geometry's shared attributes. */
const SHARED_ATTRIBUTES = [
  "position",
  "normal",
  "outlineNormal",
  "uv",
  "color",
  GENERATED_SWAY_ATTRIBUTE,
  TOY_DETAIL_ATTRIBUTE,
];

/**
 * Disposes a draw geometry. three.js frees every attribute buffer of a disposed geometry, so
 * unless this draw is the part's last one, the shared attributes and the index are detached
 * first and only the draw's own (instanced) attributes are freed.
 */
export function disposeDrawGeometry(geometry: ExtraBufferGeometry, lastUser: boolean): void {
  if (!lastUser) {
    const view = geometry as unknown as {
      deleteAttribute(name: string): void;
      setIndex(index: null): void;
    };
    for (const name of SHARED_ATTRIBUTES) view.deleteAttribute(name);
    view.setIndex(null);
  }
  geometry.dispose();
}

/** Marks the shared color attribute for upload after apply slices wrote `colors`. */
export function markColorsChanged(shared: GeneratedPartGeometry): void {
  shared.attributes.color.needsUpdate = true;
}
