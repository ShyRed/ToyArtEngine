/**
 * Paper Cutout geometries (REN-14, M03 contract §9.1): `cutout_geometry_data.ts` arrays in a
 * `BufferGeometry`, cached by outline, thickness and pattern and reference counted.
 *
 * Every cutout geometry has the same attribute set: `position`, `normal`, `outlineNormal`,
 * `edgeBand` and `cutoutPattern` (§6.1), and two groups: caps (material 0, `cutoutFront`) and side
 * walls (material 1, `cutoutEdge`). The edge band is {@link CUTOUT_EDGE_BAND_M} wide.
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";
import { CUTOUT_EDGE_BAND_M } from "../../cutouts/cutout_params.ts";
import type { BufferGeometry } from "../three_types.ts";
import type { ExtraBufferGeometry, ThreeWithExtras } from "../particles/three_extras.ts";
import { buildCutoutGeometryData, CUTOUT_PATTERN_WEIGHTS } from "./cutout_geometry_data.ts";
import { neutralToyDetail, TOY_DETAIL_ATTRIBUTE } from "../materials/toy_attributes.ts";

/** A `paperCutout.pattern` value. */
export type CutoutPattern = keyof typeof CUTOUT_PATTERN_WEIGHTS;

interface CachedGeometry {
  readonly key: string;
  readonly geometry: ExtraBufferGeometry;
  references: number;
}

/** The cutout geometries of one backend (see the module doc). */
export class CutoutGeometryCache {
  readonly #three: ThreeWithExtras;
  readonly #byKey = new Map<string, CachedGeometry>();
  readonly #byGeometry = new Map<BufferGeometry, CachedGeometry>();

  constructor(three: ThreeWithExtras) {
    this.#three = three;
  }

  /** The cache key of a card: outline points (0.01 mm), thickness and pattern. */
  static keyOf(
    outline: readonly Readonly<Vec2>[],
    thickness: number,
    pattern: CutoutPattern,
  ): string {
    let key = `${thickness.toFixed(5)}|${pattern}`;
    for (const point of outline) key += `|${point.x.toFixed(5)},${point.y.toFixed(5)}`;
    return key;
  }

  /** The shared geometry of a card; `release` it when done. */
  acquire(
    outline: readonly Readonly<Vec2>[],
    thickness: number,
    pattern: CutoutPattern,
  ): ExtraBufferGeometry {
    const key = CutoutGeometryCache.keyOf(outline, thickness, pattern);
    let entry = this.#byKey.get(key);
    if (entry === undefined) {
      entry = { key, geometry: this.#build(outline, thickness, pattern), references: 0 };
      this.#byKey.set(key, entry);
      this.#byGeometry.set(entry.geometry, entry);
    }
    entry.references++;
    return entry.geometry;
  }

  /** Gives a geometry back; the last release disposes it. */
  release(geometry: BufferGeometry): void {
    const entry = this.#byGeometry.get(geometry);
    if (entry === undefined) return;
    entry.references--;
    if (entry.references > 0) return;
    this.#byKey.delete(entry.key);
    this.#byGeometry.delete(geometry);
    geometry.dispose();
  }

  /** Cached geometries (tests). */
  get size(): number {
    return this.#byKey.size;
  }

  /** Disposes every geometry. */
  dispose(): void {
    for (const entry of this.#byKey.values()) entry.geometry.dispose();
    this.#byKey.clear();
    this.#byGeometry.clear();
  }

  #build(
    outline: readonly Readonly<Vec2>[],
    thickness: number,
    pattern: CutoutPattern,
  ): ExtraBufferGeometry {
    const three = this.#three;
    const data = buildCutoutGeometryData(
      outline,
      thickness,
      CUTOUT_EDGE_BAND_M,
      CUTOUT_PATTERN_WEIGHTS[pattern],
      // ShapeUtils needs Vector2 instances (it calls equals()).
      (contour) =>
        three.ShapeUtils.triangulateShape(contour.map((p) => new three.Vector2(p.x, p.y)), []),
    );
    const geometry = new three.BufferGeometry();
    geometry.setAttribute("position", new three.Float32BufferAttribute(data.positions, 3));
    geometry.setAttribute("normal", new three.Float32BufferAttribute(data.normals, 3));
    geometry.setAttribute(
      "outlineNormal",
      new three.Float32BufferAttribute(data.outlineNormals, 3),
    );
    geometry.setAttribute("edgeBand", new three.Float32BufferAttribute(data.edgeBand, 1));
    geometry.setAttribute("cutoutPattern", new three.Float32BufferAttribute(data.pattern, 3));
    geometry.setAttribute(
      TOY_DETAIL_ATTRIBUTE,
      new three.Float32BufferAttribute(neutralToyDetail(data.positions.length / 3), 4),
    );
    geometry.setIndex(data.indices);
    geometry.addGroup(0, data.capIndexCount, 0);
    geometry.addGroup(data.capIndexCount, data.indices.length - data.capIndexCount, 1);
    geometry.computeBoundingSphere();
    return geometry;
  }
}
