/**
 * `MeshData` → three.js geometry (M11 contract §11.2), the thin three.js side of generated content.
 *
 * - A {@link GeneratedPartGeometry} holds one part's shared attributes: `position`, `normal`, `uv`
 *   and the index use the worker's arrays without copying; `color` (vec3, linear) is computed
 *   from the Palette Vector by `palette_colors.ts` in apply slices; `sway` (float) comes from
 *   `MeshData.sway`; `outlineNormal` is the `normal` attribute itself (M03 attribute set rule).
 * - {@link drawGeometry} gives each draw (an instanced batch or a static batch mesh) its own
 *   `BufferGeometry` over those shared attributes, so per-instance attributes never clash and a
 *   recolor of the shared `color` attribute reaches every draw of the part. Instanced draws leave
 *   out `uv` and `outlineNormal` so all instanced batches share their programs.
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
    readonly index: BufferAttribute;
  };
  /** Vertices of the part. */
  readonly vertexCount: number;
}

/** The three.js constructors this file uses (all exported by `three/webgpu`). */
interface GeometryThree {
  readonly BufferAttribute: new (
    array: Float32Array | Uint32Array,
    itemSize: number,
  ) => BufferAttribute;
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
      index: new T.BufferAttribute(part.indices, 1),
    },
    vertexCount,
  };
}

/**
 * Shared attributes an instanced draw leaves out: the generated graphs read neither, and three.js
 * shares one node build between instanced meshes only while the geometry's attributes plus the
 * instance matrix fit in 8 vertex buffers (`canReferenceInstanceData`, three 0.187). With them
 * (6 shared + 3 per-instance + the matrix) every batch built its own programs: a distinct shader
 * per instance count, compiled on the main thread when the batch first drew.
 */
export const INSTANCED_OMITTED_ATTRIBUTES: readonly string[] = ["uv", "outlineNormal"];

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
  }
  geometry.setAttribute("color", a.color);
  geometry.setAttribute(GENERATED_SWAY_ATTRIBUTE, a.sway);
  (geometry as unknown as { setIndex(index: BufferAttribute): void }).setIndex(a.index);
  geometry.computeBoundingSphere();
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
