/**
 * The GPU side of one Grass Field (REN-38; M21 contract §12.2): its tile, density and height
 * textures, its uniforms, and its two draws (blades and cards), each a mesh whose geometry is
 * drawn `instanceCount` times with no per-instance buffers. Per Frame only uniforms, texture
 * contents and instance counts change (I2).
 *
 * @module
 */

import type { GrassDensityGrid } from "../../grass/grass_density.ts";
import { createCardGeometry, createGrassCardMaterial } from "./grass_cards.ts";
import type { GrassFieldSource } from "./grass_field_sources.ts";
import { GRASS_HEIGHT_SAMPLES } from "./grass_heights.ts";
import {
  type Any,
  createBladeGeometry,
  createGrassBladeMaterial,
  type GrassFieldUniforms,
  type GrassSharedUniforms,
} from "./grass_material.ts";
import { emptyGrassTileTexture, GRASS_DRAW_TILES, GRASS_TILE_ROWS } from "./grass_tile_records.ts";

/** One field's textures, uniforms and draws. */
export class GrassFieldDraw {
  /** The source the draw was built from (a rebuilt source gets a new draw). */
  readonly source: GrassFieldSource;
  /** Tile records, written by the renderer each Frame. */
  readonly tileData: Float32Array = emptyGrassTileTexture();
  readonly uniforms: GrassFieldUniforms;
  readonly blades: Any;
  readonly cards: Any;
  #heightsVersion = -1;
  readonly #textures: Any[];

  constructor(three: Any, shared: GrassSharedUniforms, scene: Any, source: GrassFieldSource) {
    this.source = source;
    const T = three.TSL;
    const tiles = dataTexture(three, this.tileData, GRASS_DRAW_TILES, GRASS_TILE_ROWS, "rgba");
    const density = densityTexture(three, source.grid);
    const heights = dataTexture(
      three,
      new Float32Array(GRASS_HEIGHT_SAMPLES * GRASS_HEIGHT_SAMPLES),
      GRASS_HEIGHT_SAMPLES,
      GRASS_HEIGHT_SAMPLES,
      "red",
    );
    this.#textures = [tiles, density, heights];
    this.uniforms = {
      tiles,
      density,
      heights,
      offset: T.uniform(new three.Vector3()),
      size: T.uniform(new three.Vector2(source.size.x, source.size.y)),
      grid: T.uniform(new three.Vector2(source.grid.columns, source.grid.rows)),
      cellM: T.uniform(source.grid.cellM),
      bladeHeight: T.uniform(source.params.bladeHeight),
      wind: T.uniform(source.params.wind),
      seed: T.uniform(source.params.seed >>> 0, "uint"),
      color: T.uniform(new three.Color(0.3, 0.6, 0.25)),
    };
    this.blades = drawMesh(
      three,
      createBladeGeometry(three),
      createGrassBladeMaterial(three, shared, this.uniforms),
    );
    this.blades.name = `toyart:grass:${source.key}:blades`;
    this.cards = drawMesh(
      three,
      createCardGeometry(three),
      createGrassCardMaterial(three, shared, this.uniforms),
    );
    this.cards.name = `toyart:grass:${source.key}:cards`;
    scene.add(this.blades, this.cards);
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
    const u = this.uniforms;
    u.offset.value.set(
      source.centre.x - source.size.x / 2 - origin.x,
      source.centre.y - origin.y,
      source.centre.z - source.size.y / 2 - origin.z,
    );
    u.bladeHeight.value = source.params.bladeHeight;
    u.wind.value = source.params.wind;
    if (this.#heightsVersion !== source.heightsVersion) {
      this.#heightsVersion = source.heightsVersion;
      u.heights.image.data.set(source.heights);
      u.heights.needsUpdate = true;
    }
    u.tiles.needsUpdate = true;
    this.blades.geometry.instanceCount = bladeInstances;
    this.cards.geometry.instanceCount = cardInstances;
    this.blades.visible = bladeInstances > 0;
    this.cards.visible = cardInstances > 0;
  }

  /** Removes the draws and frees their GPU resources. */
  dispose(): void {
    for (const mesh of [this.blades, this.cards]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    for (const texture of this.#textures) texture.dispose();
  }
}

/** A grass draw: never frustum-culled (its geometry is one blade), receives shadows only. */
function drawMesh(three: Any, geometry: Any, material: Any): Any {
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  return mesh;
}

/** A float texture read with texel loads (nearest, no mipmaps). */
function dataTexture(
  three: Any,
  data: Float32Array,
  width: number,
  height: number,
  format: "rgba" | "red",
): Any {
  const texture = new three.DataTexture(
    data,
    width,
    height,
    format === "rgba" ? three.RGBAFormat : three.RedFormat,
    three.FloatType,
  );
  texture.minFilter = three.NearestFilter;
  texture.magFilter = three.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** The density grid as a one-byte red texture. */
function densityTexture(three: Any, grid: GrassDensityGrid): Any {
  const texture = new three.DataTexture(
    grid.cells,
    grid.columns,
    grid.rows,
    three.RedFormat,
    three.UnsignedByteType,
  );
  texture.minFilter = three.NearestFilter;
  texture.magFilter = three.NearestFilter;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}
