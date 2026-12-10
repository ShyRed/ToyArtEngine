/**
 * The grass materials of one backend (REN-38; M21 contract §9.1, §12.2): one blade and one card
 * material for every Grass Field, whose field inputs are read per drawn object
 * (`createGrassFieldUniforms`), so fields added in play (Open World Chunks streaming in, fields
 * walked into range) build no node material.
 *
 * During the Level warm-up's hidden Frames ({@link GrassMaterials.setWarmUp}) a pair of warm-up
 * draws with a grassless field (density 0, blade height 0: every instance collapses) draws one
 * instance each, so both pipelines compile before play even when no field is in range at load.
 *
 * @module
 */

import { createCardGeometry, createGrassCardMaterial } from "./grass_cards.ts";
import { tagRenderPass } from "../passes/render_pass_tags.ts";
import {
  createGrassFieldValues,
  disposeGrassFieldValues,
  GRASS_FIELD_USER_DATA,
  type GrassFieldValues,
} from "./grass_field_values.ts";
import {
  type Any,
  createBladeGeometry,
  createGrassBladeMaterial,
  createGrassFieldUniforms,
  type GrassSharedUniforms,
} from "./grass_material.ts";

/** The shared materials and the warm-up draws of one backend. */
export class GrassMaterials {
  /** The blade material of every field. */
  readonly blades: Any;
  /** The card material of every field. */
  readonly cards: Any;
  readonly #fallback: GrassFieldValues;
  readonly #warmUp: readonly Any[];

  constructor(three: Any, shared: GrassSharedUniforms, scene: Any) {
    this.#fallback = createGrassFieldValues(three, {
      columns: 1,
      rows: 1,
      cellM: 1,
      cells: new Uint8Array(1),
    }, { x: 1, y: 1 });
    const field = createGrassFieldUniforms(three, this.#fallback);
    this.blades = createGrassBladeMaterial(three, shared, field);
    this.cards = createGrassCardMaterial(three, shared, field);
    this.#warmUp = [
      createGrassDrawMesh(three, createBladeGeometry(three), this.blades, this.#fallback),
      createGrassDrawMesh(three, createCardGeometry(three), this.cards, this.#fallback),
    ];
    for (const mesh of this.#warmUp) {
      mesh.name = "toyart:grass:warmUp";
      mesh.geometry.instanceCount = 1;
      scene.add(mesh);
    }
  }

  /** The Level warm-up's hidden Frames: the warm-up draws draw (one collapsed instance each). */
  setWarmUp(warmUp: boolean): void {
    for (const mesh of this.#warmUp) mesh.visible = warmUp;
  }

  /** True while the warm-up draws are shown (tests). */
  get warmingUp(): boolean {
    return this.#warmUp[0].visible === true;
  }

  /** Removes the warm-up draws and frees the materials. */
  dispose(): void {
    for (const mesh of this.#warmUp) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.blades.dispose();
    this.cards.dispose();
    disposeGrassFieldValues(this.#fallback);
  }
}

/**
 * A grass draw of `values` through a shared material: never frustum-culled (its geometry is one
 * blade), receives shadows only, hidden until it has instances.
 */
export function createGrassDrawMesh(
  three: Any,
  geometry: Any,
  material: Any,
  values: GrassFieldValues,
): Any {
  const mesh = new three.Mesh(geometry, material);
  tagRenderPass(mesh, "grass"); // M24 §4.2
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  mesh.userData[GRASS_FIELD_USER_DATA] = values;
  return mesh;
}
