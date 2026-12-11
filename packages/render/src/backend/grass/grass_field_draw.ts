/**
 * The GPU side of one Grass Field (REN-38; M21 contract §12.2): its tile, density and height
 * textures and uniform values ({@link GrassFieldValues}), and its two draws (blades and cards),
 * each a mesh through the backend's shared grass material (`grass_materials.ts`) whose geometry is
 * drawn `instanceCount` times with no per-instance buffers. Per Frame only uniform values, texture
 * contents and instance counts change (I2); a new field builds no node material.
 *
 * @module
 */

import { createCardGeometry } from "./grass_cards.ts";
import type { GrassFieldSource } from "./grass_field_source.ts";
import {
  createGrassFieldValues,
  disposeGrassFieldValues,
  type GrassFieldValues,
} from "./grass_field_values.ts";
import { type Any, createBladeGeometry } from "./grass_material.ts";
import { createGrassDrawMesh, type GrassMaterials } from "./grass_materials.ts";

/** One field's textures, values and draws. */
export class GrassFieldDraw {
  /** The source the draw was built from (a rebuilt source gets a new draw). */
  readonly source: GrassFieldSource;
  /** The values both draws read; `tiles.image.data` is written by the renderer each Frame. */
  readonly values: GrassFieldValues;
  readonly blades: Any;
  readonly cards: Any;
  #heightsVersion = -1;

  constructor(three: Any, materials: GrassMaterials, scene: Any, source: GrassFieldSource) {
    this.source = source;
    this.values = createGrassFieldValues(three, source.grid, source.size);
    this.blades = createGrassDrawMesh(
      three,
      createBladeGeometry(three, source.bladeSegments ?? 3),
      materials.blades,
      this.values,
    );
    this.blades.name = `toyart:grass:${source.key}:blades`;
    this.cards = createGrassDrawMesh(
      three,
      createCardGeometry(three),
      materials.cards,
      this.values,
    );
    this.cards.name = `toyart:grass:${source.key}:cards`;
    scene.add(this.blades, this.cards);
  }

  /** Tile records, written by the renderer each Frame. */
  get tileData(): Float32Array {
    return this.values.tiles.image.data;
  }

  /**
   * Writes this Frame's values: render-space position (`origin` = the Floating Origin), field
   * parameters, heights when they changed, the tile texture and both instance counts.
   * Allocation-free.
   */
  update(
    origin: { readonly x: number; readonly y: number; readonly z: number },
    bladeInstances: number,
    cardInstances: number,
  ): void {
    const source = this.source;
    const values = this.values;
    values.offset.set(
      source.centre.x - source.size.x / 2 - origin.x,
      source.centre.y - origin.y,
      source.centre.z - source.size.y / 2 - origin.z,
    );
    values.bladeHeight = source.params.bladeHeight;
    values.wind = source.params.wind;
    values.seed = source.params.seed >>> 0;
    if (this.#heightsVersion !== source.heightsVersion) {
      this.#heightsVersion = source.heightsVersion;
      values.heights.image.data.set(source.heights);
      values.heights.needsUpdate = true;
    }
    values.tiles.needsUpdate = true;
    this.blades.geometry.instanceCount = bladeInstances;
    this.cards.geometry.instanceCount = cardInstances;
    this.blades.visible = bladeInstances > 0;
    this.cards.visible = cardInstances > 0;
  }

  /** Removes the draws and frees their geometry and textures (the materials are shared). */
  dispose(): void {
    for (const mesh of [this.blades, this.cards]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    disposeGrassFieldValues(this.values);
  }
}
