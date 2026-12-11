/**
 * The Grass Field blade material (REN-38; M21 contract §12.2): every blade is built in the vertex
 * stage from its instance index alone. One draw per field: a 7-vertex blade drawn
 * `instanceCount` times, no per-instance buffers.
 *
 * Per vertex: the instance's tile comes from a binary search over the field's tile records
 * (`grass_tile_records.ts`), the blade's index in its tile, tile key and field seed give a
 * jittered root, yaw, height and lightness; a blade whose hash lies at or above the density of
 * its cell collapses to zero area. The ground height is bilinear in the field's height grid
 * (`grass_heights.ts`). The tip leans away from the {@link GRASS_MAX_BENDERS} benders (the
 * `grassBendOffset` reference, capped at `GRASS_MAX_BEND`) and sways in the wind on the render
 * clock. Colour is the field's Palette Slot, darker at the root and lighter at the tip.
 *
 * Every per-Frame or per-field change is a uniform or a texture's contents (I2); the graph is the
 * same for every field, and one blade and one card material serve every field of a backend
 * (`grass_materials.ts`): the field's inputs are per-object uniforms and texture loads read from
 * the drawn mesh's `GrassFieldValues`, so a new field builds no node material in play.
 *
 * - Implementation note (N): blades and cards use a lit node material of their own (roughness 1,
 *   view-space up normals, colour from the slot) rather than a toy material graph, so the grass
 *   adds no toy material kind; the height grid is a 33 × 33 float texture read with four texel
 *   loads (bilinear in the shader) instead of a filtered R16 texture, which WebGL2 and WebGPU both
 *   read without a float-filtering extension.
 *
 * @module
 */

import { GRASS_BENDER_STRIDE, GRASS_MAX_BEND } from "../../grass/grass_bend.ts";
import { GRASS_MAX_BENDERS } from "../../grass/grass_types.ts";
import { WIND_DEFAULTS } from "../generated/generated_wind.ts";
import { NO_CONTACT_SHADOWS } from "../materials/toy_lighting_model.ts";
import { GRASS_FIELD_USER_DATA, type GrassFieldValues } from "./grass_field_values.ts";
import { GRASS_HEIGHT_SAMPLES } from "./grass_heights.ts";
import { GRASS_DRAW_TILES } from "./grass_tile_records.ts";

/**
 * TSL nodes and the three.js module, untyped here: the vertex stage uses swizzles, integer
 * conversions and texel loads the backend's `three_types*.ts` do not describe.
 */
// deno-lint-ignore no-explicit-any
export type Any = any;

/** Blade width at the root, m (TUNED). */
export const GRASS_BLADE_WIDTH_M = 0.035;

/** Wind lean of a blade, m per m of height at full sway and `wind` 1 (TUNED). */
export const GRASS_WIND_LEAN = 0.22;

/** The 7 blade vertices: (half-width share with side, height share); pairs, then the tip. */
export const BLADE_VERTICES: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [-0.8, 0.4],
  [0.8, 0.4],
  [-0.5, 0.75],
  [0.5, 0.75],
  [0, 1],
];

/** The blade's 5 triangles. */
export const BLADE_INDICES: readonly number[] = [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6];

/**
 * The 5 vertices of the two-segment blade of Open World fields (M23 §6.6): the root pair, a pair
 * at half height and the tip. The middle pair's width (0.8) gives the blade the same area as
 * {@link BLADE_VERTICES}, so a field covers the ground as densely with 3 triangles a blade.
 */
export const SHORT_BLADE_VERTICES: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [-0.8, 0.5],
  [0.8, 0.5],
  [0, 1],
];

/** The two-segment blade's 3 triangles. */
export const SHORT_BLADE_INDICES: readonly number[] = [0, 1, 2, 2, 1, 3, 2, 3, 4];

/** Segments of a blade: 3 ({@link BLADE_VERTICES}) or 2 ({@link SHORT_BLADE_VERTICES}). */
export type GrassBladeSegments = 2 | 3;

/** The uniforms every field shares (one set per backend). */
export interface GrassSharedUniforms {
  /** Render clock seconds. */
  readonly time: Any;
  /** `GRASS_MAX_BENDERS × GRASS_BENDER_STRIDE` floats packed into vec4s. */
  readonly benders: Any;
  /** The vec4 values behind {@link benders}. */
  readonly benderValues: readonly Any[];
}

/** Loads a texel (an `ivec2`) of one of the drawn field's textures. */
export type GrassTexelLoad = (texel: Any) => Any;

/**
 * The field inputs of the shared grass materials: per-object uniforms and texture loads that read
 * the drawn object's `userData[GRASS_FIELD_USER_DATA]` ({@link GrassFieldValues}) before each
 * draw, so every field draws through the same two materials.
 */
export interface GrassFieldUniforms {
  /** Tile records (`GRASS_DRAW_TILES × 4` RGBA float texels). */
  readonly tiles: GrassTexelLoad;
  /** Density bytes (`columns × rows`, red). */
  readonly density: GrassTexelLoad;
  /** Ground heights (`GRASS_HEIGHT_SAMPLES²` floats, red). */
  readonly heights: GrassTexelLoad;
  /** Render-space position of the field's −X −Z corner at its own height. */
  readonly offset: Any;
  /** Field size (x, z), m. */
  readonly size: Any;
  /** Density grid (columns, rows) and cell edge. */
  readonly grid: Any;
  readonly cellM: Any;
  readonly bladeHeight: Any;
  readonly wind: Any;
  readonly seed: Any;
  /** Linear colour of the field's Palette Slot. */
  readonly color: Any;
}

/** What three's per-object node update hands a callback. */
interface ObjectFrame {
  readonly object?: { readonly userData?: Record<string, unknown> } | null;
}

/**
 * The per-object field inputs. `fallback` (a field without grass) is read by an object without
 * values and gives the textures their formats when the graphs build.
 */
export function createGrassFieldUniforms(
  three: Any,
  fallback: GrassFieldValues,
): GrassFieldUniforms {
  const T = three.TSL;
  const valuesOf = (frame: ObjectFrame): GrassFieldValues =>
    (frame.object?.userData?.[GRASS_FIELD_USER_DATA] as GrassFieldValues | undefined) ?? fallback;
  const perObject = (initial: Any, read: (values: GrassFieldValues) => Any, type?: string) =>
    (type === undefined ? T.uniform(initial) : T.uniform(initial, type)).onObjectUpdate(
      (frame: ObjectFrame) => read(valuesOf(frame)),
    );
  // Every load is a copy of one texture node that refers back to it (three's `referenceNode`):
  // each sets the shared texture per drawn object, and all of them share one binding.
  const texels = (read: (values: GrassFieldValues) => Any): GrassTexelLoad => {
    const base = T.texture(read(fallback));
    const update = (frame: ObjectFrame) => read(valuesOf(frame));
    return (texel) => T.textureLoad(base, texel).onObjectUpdate(update);
  };
  return {
    tiles: texels((values) => values.tiles),
    density: texels((values) => values.density),
    heights: texels((values) => values.heights),
    offset: perObject(fallback.offset, (values) => values.offset),
    size: perObject(fallback.size, (values) => values.size),
    grid: perObject(fallback.grid, (values) => values.grid),
    cellM: perObject(fallback.cellM, (values) => values.cellM),
    bladeHeight: perObject(fallback.bladeHeight, (values) => values.bladeHeight),
    wind: perObject(fallback.wind, (values) => values.wind),
    seed: perObject(fallback.seed >>> 0, (values) => values.seed >>> 0, "uint"),
    color: perObject(fallback.color, (values) => values.color),
  };
}

/** Creates the shared uniforms. */
export function createGrassSharedUniforms(three: Any): GrassSharedUniforms {
  const T = three.TSL;
  const benderValues: Any[] = [];
  const vectors = Math.ceil((GRASS_MAX_BENDERS * GRASS_BENDER_STRIDE) / 4);
  for (let i = 0; i < vectors; i++) benderValues.push(new three.Vector4(0, 0, 0, 0));
  return { time: T.uniform(0), benders: T.uniformArray(benderValues, "vec4"), benderValues };
}

/** Copies packed benders (`GrassBenders.packed`) into the shared uniform. Allocation-free. */
export function uploadGrassBenders(shared: GrassSharedUniforms, packed: Float32Array): void {
  const values = shared.benderValues;
  for (let i = 0; i < values.length; i++) {
    const base = i * 4;
    values[i].set(
      packed[base] ?? 0,
      packed[base + 1] ?? 0,
      packed[base + 2] ?? 0,
      packed[base + 3] ?? 0,
    );
  }
}

/** The per-blade values both the blade and the card stage derive from the instance index. */
export interface GrassInstance {
  /** Field-local root (x, z), m. */
  readonly root: Any;
  /** Ground height at the root relative to the field. */
  readonly ground: Any;
  /** 1 when the blade survives its cell's density, else 0. */
  readonly keep: Any;
  /** Density of the root's cell, 0–1. */
  readonly density: Any;
  /** Card fade of the tile (0 for blades). */
  readonly fade: Any;
  /** `random(k)`: a per-blade hash in [0, 1) for stream `k`. */
  readonly random: (k: number) => Any;
}

/** The instance's tile and blade values for the draw whose records start at texture row `rowA`. */
export function grassInstance(three: Any, field: GrassFieldUniforms, rowA: number): GrassInstance {
  const T = three.TSL;
  const index = T.instanceIndex.toFloat();
  let slot: Any = T.float(0);
  for (let half = GRASS_DRAW_TILES / 2; half >= 1; half /= 2) {
    const candidate = slot.add(half);
    const start = field.tiles(T.ivec2(candidate, rowA)).z;
    slot = T.select(start.lessThanEqual(index), candidate, slot);
  }
  const recordA = field.tiles(T.ivec2(slot, rowA));
  const recordB = field.tiles(T.ivec2(slot, rowA + 1));
  const blade = index.sub(recordA.z);
  const base = blade.toUint().add(recordA.w.toUint().mul(T.uint(48271))).add(
    field.seed.mul(T.uint(16807)),
  );
  const random = (k: number) => T.hash(base.mul(T.uint(8)).add(T.uint(k)));
  const root = T.vec2(recordA.x, recordA.y).add(T.vec2(random(0), random(1)).mul(recordB.xy));
  const cell = T.clamp(T.floor(root.div(field.cellM)), T.vec2(0, 0), field.grid.sub(1));
  const density = field.density(T.ivec2(cell)).x;
  const keep = T.step(random(2), density); // 1 when random(2) ≤ density
  return { root, ground: groundHeight(T, field, root), keep, density, fade: recordB.z, random };
}

/** Bilinear ground height at the field-local `root` from four texel loads. */
function groundHeight(T: Any, field: GrassFieldUniforms, root: Any): Any {
  const last = GRASS_HEIGHT_SAMPLES - 1;
  const at = T.clamp(root.div(field.size).mul(last), T.vec2(0, 0), T.vec2(last, last));
  const corner = T.min(T.floor(at), T.vec2(last - 1, last - 1));
  const t = at.sub(corner);
  const load = (dx: number, dz: number) => field.heights(T.ivec2(corner.add(T.vec2(dx, dz)))).x;
  const top = T.mix(load(0, 0), load(1, 0), t.x);
  const bottom = T.mix(load(0, 1), load(1, 1), t.x);
  return T.mix(top, bottom, t.y);
}

/** Tip offset (x, z) in m per m of height from the benders at the render-space `rootRender`. */
function bendOffset(T: Any, shared: GrassSharedUniforms, rootRender: Any): Any {
  const vectors: Any[] = shared.benderValues.map((_: unknown, i: number) =>
    shared.benders.element(i)
  );
  const component = (k: number) => vectors[k >> 2][["x", "y", "z", "w"][k & 3]];
  let offset: Any = T.vec2(0, 0);
  for (let i = 0; i < GRASS_MAX_BENDERS; i++) {
    const base = i * GRASS_BENDER_STRIDE;
    const away = T.vec2(rootRender.x.sub(component(base)), rootRender.z.sub(component(base + 2)));
    const radius = T.max(component(base + 3), 1e-4);
    const distance = T.max(T.length(away), 1e-4);
    const falloff = T.max(T.float(1).sub(distance.div(radius)), 0);
    const push = component(base + 4).mul(falloff).mul(falloff);
    offset = offset.add(away.div(distance).mul(push));
  }
  const length = T.length(offset);
  return offset.mul(T.min(T.float(1), T.float(GRASS_MAX_BEND).div(T.max(length, 1e-6))));
}

/** The blade stage: `positionNode`, `normalNode` and `colorNode` of one field's material. */
export function grassBladeNodes(
  three: Any,
  shared: GrassSharedUniforms,
  field: GrassFieldUniforms,
): { positionNode: Any; normalNode: Any; colorNode: Any } {
  const T = three.TSL;
  const blade = grassInstance(three, field, 0);
  const side = T.positionGeometry.x;
  const t = T.positionGeometry.y;
  const height = field.bladeHeight.mul(T.float(0.75).add(blade.random(3).mul(0.5)))
    .mul(T.float(0.6).add(blade.density.mul(0.4))).mul(blade.keep);
  const yaw = blade.random(4).mul(Math.PI * 2);
  const across = T.vec2(T.cos(yaw), T.sin(yaw)).mul(side.mul(GRASS_BLADE_WIDTH_M)).mul(blade.keep);
  const rootRender = field.offset.add(T.vec3(blade.root.x, blade.ground, blade.root.y));
  const phase = blade.root.x.mul(0.35).add(blade.root.y.mul(0.27));
  const sway = T.sin(shared.time.mul((2 * Math.PI) / WIND_DEFAULTS.periodS).add(phase))
    .mul(field.wind).mul(GRASS_WIND_LEAN).mul(T.float(0.7).add(blade.random(5).mul(0.6)));
  const wind = T.vec2(WIND_DEFAULTS.direction.x, WIND_DEFAULTS.direction.y).mul(sway);
  const lean = bendOffset(T, shared, rootRender).add(wind);
  const curve = t.mul(t).mul(height);
  const rise = t.mul(height).mul(T.float(1).sub(T.dot(lean, lean).mul(0.35)));
  const positionNode = field.offset.add(T.vec3(
    blade.root.x.add(across.x).add(lean.x.mul(curve)),
    blade.ground.add(rise),
    blade.root.y.add(across.y).add(lean.y.mul(curve)),
  ));
  const lightness = T.varying(T.float(0.88).add(blade.random(6).mul(0.24)), "grassLightness");
  const shade = T.mix(T.float(0.62), T.float(1.18), T.varying(t, "grassHeightShare"));
  return {
    positionNode,
    normalNode: T.transformNormalToView(T.vec3(0, 1, 0)),
    colorNode: field.color.mul(shade).mul(lightness),
  };
}

/**
 * The blade geometry, drawn `instanceCount` times: 7 vertices and 5 triangles with 3 `segments`,
 * 5 vertices and 3 triangles with 2. Both have the same attributes, so they draw through the same
 * blade pipeline.
 */
export function createBladeGeometry(three: Any, segments: GrassBladeSegments = 3): Any {
  const vertices = segments === 2 ? SHORT_BLADE_VERTICES : BLADE_VERTICES;
  const geometry = new three.InstancedBufferGeometry();
  const positions = new Float32Array(vertices.length * 3);
  vertices.forEach(([side, t], i) => {
    positions[i * 3] = side;
    positions[i * 3 + 1] = t;
  });
  geometry.setAttribute("position", new three.BufferAttribute(positions, 3));
  geometry.setIndex([...(segments === 2 ? SHORT_BLADE_INDICES : BLADE_INDICES)]);
  geometry.instanceCount = 0;
  return geometry;
}

/** The blade material every field draws through (its inputs are per object). */
export function createGrassBladeMaterial(
  three: Any,
  shared: GrassSharedUniforms,
  field: GrassFieldUniforms,
): Any {
  const material = new three.MeshStandardNodeMaterial();
  const nodes = grassBladeNodes(three, shared, field);
  material.positionNode = nodes.positionNode;
  material.normalNode = nodes.normalNode;
  material.colorNode = nodes.colorNode;
  material.roughness = 1;
  material.metalness = 0;
  material.side = three.DoubleSide;
  material.name = "toyart:grassBlades";
  material.userData[NO_CONTACT_SHADOWS] = true; // M21 §8.2: blades would shadow each other
  return material;
}
