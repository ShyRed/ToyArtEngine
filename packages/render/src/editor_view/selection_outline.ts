/**
 * The editor's selection outline (M08 contract §6.3): every selected Entity draws a screen-constant
 * outline of {@link SELECTION_OUTLINE_PX} px in {@link SELECTION_OUTLINE_COLOR}, for meshes, glTF
 * models and Paper Cutouts, independent of Style outlines and the Quality Preset. Editor-only
 * derived state: never saved, and left out of captures with `capture({ editor: false })`.
 *
 * - One child per pickable mesh of the Entity's render object, named `selection:<id>`, sharing
 *   the mesh's geometry (so it follows the placement, `feelPose` and wobble) and drawn with an
 *   inverted-hull material extruded in clip space by a fixed pixel width (the outline hull math of
 *   M03 §7.1 without the 1080 p scaling and without Style): back faces, no depth write.
 * - It extrudes along `outlineNormal` when the geometry has it (toy shapes, glTF models, cards),
 *   else along `normalLocal`; a skinned primitive gets a `SkinnedMesh` bound to its skeleton
 *   (`createSkinnedHull`), so the outline follows the bones.
 * - Render objects are replaced on restyles and rebuilds, so {@link SelectionOutline.update} runs
 *   every Frame: it re-attaches outlines whose object changed, whose meshes left the object (a
 *   model replacing its placeholder) or got a new geometry (a restyled shape), and an empty
 *   attachment once the object has meshes. It allocates only when it re-attaches.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";
import { isSkippedChild } from "../picking/pick.ts";
import { toyThree } from "../backend/materials/toy_three.ts";
import { createSkinnedHull } from "../backend/outline/skinned_hulls.ts";
import { OUTLINE_NORMAL_ATTRIBUTE } from "../backend/outline/smooth_normals.ts";
import type { Material, Mesh, Object3D, ThreeModule, TslUniform } from "../backend/three_types.ts";
import { isSkinnedMesh } from "../backend/three_types_skinning.ts";

/** TUNED (M08 §6.3): the selection outline width in CSS px, at any distance and Quality Preset. */
export const SELECTION_OUTLINE_PX = 2;
/** TUNED (M08 §6.3): the editor accent color of the selection outline (sRGB). */
export const SELECTION_OUTLINE_COLOR = "#FFB020";
/** Name prefix of outline children (picking and bounds skip them). */
export const SELECTION_CHILD_PREFIX = "selection:";

/** The outline children attached to one selected Entity's render object. */
interface Attached {
  readonly object: Object3D;
  readonly children: Object3D[];
  /** The mesh each child outlines (same index). */
  readonly sources: Mesh[];
  /** The geometry each source had when its child was built (same index). */
  readonly geometries: unknown[];
}

/** The two outline materials and the shared width uniform. */
interface OutlineMaterials {
  /** Extrudes along the `outlineNormal` attribute. */
  readonly smoothed: Material;
  /** Extrudes along `normalLocal` (skinned primitives, geometries without `outlineNormal`). */
  readonly local: Material;
  /** Width in drawing-buffer px (CSS px × pixel ratio). */
  readonly widthPx: TslUniform<number>;
}

/** Creates the outline materials (see the module doc). */
function createOutlineMaterials(three: ThreeModule): OutlineMaterials {
  const toy = toyThree(three);
  const tsl = three.TSL;
  const {
    attribute,
    cameraProjectionMatrix,
    cameraViewMatrix,
    length,
    max,
    modelNormalMatrix,
    modelViewMatrix,
    normalLocal,
    positionLocal,
    screenSize,
    vec2,
    vec4,
  } = tsl;
  const widthPx = tsl.uniform(SELECTION_OUTLINE_PX);
  const color = tsl.uniform(new three.Color(SELECTION_OUTLINE_COLOR));
  const create = (smoothed: boolean): Material => {
    const clip = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(positionLocal, 1));
    const normal = smoothed ? attribute(OUTLINE_NORMAL_ATTRIBUTE, "vec3") : normalLocal;
    const viewNormal = cameraViewMatrix.mul(vec4(modelNormalMatrix.mul(normal), 0));
    const clipNormal = cameraProjectionMatrix.mul(vec4(viewNormal.xyz, 0)).xy;
    const direction = clipNormal.div(max(length(clipNormal), 1e-6));
    const height = screenSize.y;
    const offset = direction
      .mul(vec2(height.div(screenSize.x), 1))
      .mul(widthPx.mul(2).div(height))
      .mul(clip.w);
    const material = new toy.MeshBasicNodeMaterial();
    material.name = smoothed ? "editor:selectionOutline" : "editor:selectionOutlineLocal";
    material.side = toy.BackSide;
    material.depthWrite = false;
    material.fog = false;
    material.colorNode = color;
    material.vertexNode = vec4(clip.xy.add(offset), clip.zw);
    return material;
  };
  return { smoothed: create(true), local: create(false), widthPx };
}

/** True when the geometry carries the smoothed outline normal. */
function hasOutlineNormal(mesh: Mesh): boolean {
  const attributes = (mesh.geometry as { readonly attributes?: Record<string, unknown> })
    .attributes;
  return attributes !== undefined && attributes[OUTLINE_NORMAL_ATTRIBUTE] !== undefined;
}

/** The meshes of a render object that get an outline (no hulls, no outlines, no lines). */
function outlinedMeshes(object: Object3D, out: Mesh[]): void {
  if (isSkippedChild(object)) return;
  const mesh = object as Mesh & { readonly isMesh?: boolean; readonly isLine?: boolean };
  if (mesh.isMesh === true && mesh.isLine !== true) out.push(mesh);
  for (const child of object.children) outlinedMeshes(child, out);
}

/** True when `node` is `root` or hangs (at any depth) under it. */
function isDescendant(node: Object3D, root: Object3D): boolean {
  let current: Object3D | null = node;
  while (current !== null && current !== undefined) {
    if (current === root) return true;
    current = (current as { readonly parent?: Object3D | null }).parent ?? null;
  }
  return false;
}

/** The selection outline of one backend (see the module doc). */
export class SelectionOutline {
  readonly #three: ThreeModule;
  #materials: OutlineMaterials | null = null;
  #selected: readonly EntityId[] = [];
  readonly #attached = new Map<EntityId, Attached>();
  #visible = true;
  /** Scratch list of {@link #intact} (no per-Frame allocation). */
  readonly #scratch: Mesh[] = [];

  constructor(three: ThreeModule) {
    this.#three = three;
  }

  /** The selected Entity ids (the last set). */
  get selected(): readonly EntityId[] {
    return this.#selected;
  }

  /** Replaces the selection; [] clears it. Outlines attach at the next {@link update}. */
  set(ids: readonly EntityId[]): void {
    this.#selected = [...new Set(ids)];
    for (const [id, attached] of this.#attached) {
      if (!this.#selected.includes(id)) {
        this.#detach(attached);
        this.#attached.delete(id);
      }
    }
  }

  /**
   * Per Frame: attaches outlines to the current render object of every selected Entity (`objectOf`
   * gives it; undefined while it has none) and writes the width for `pixelRatio`.
   */
  update(objectOf: (id: EntityId) => Object3D | undefined, pixelRatio: number): void {
    const selected = this.#selected;
    if (selected.length === 0) return;
    const materials = this.#materials ??= createOutlineMaterials(this.#three);
    materials.widthPx.value = SELECTION_OUTLINE_PX * (pixelRatio > 0 ? pixelRatio : 1);
    for (let i = 0; i < selected.length; i++) {
      const id = selected[i];
      const object = objectOf(id);
      const attached = this.#attached.get(id);
      if (attached !== undefined && attached.object === object && this.#intact(attached)) continue;
      if (attached !== undefined) this.#detach(attached);
      if (object === undefined) {
        this.#attached.delete(id);
        continue;
      }
      this.#attached.set(id, this.#attach(id, object, materials));
    }
  }

  /** Shows or hides every outline (captures with `editor: false`); returns the previous state. */
  setVisible(visible: boolean): boolean {
    const previous = this.#visible;
    this.#visible = visible;
    for (const attached of this.#attached.values()) {
      for (const child of attached.children) child.visible = visible;
    }
    return previous;
  }

  /** Removes every outline and frees the materials. */
  dispose(): void {
    for (const attached of this.#attached.values()) this.#detach(attached);
    this.#attached.clear();
    this.#selected = [];
    if (this.#materials !== null) {
      this.#materials.smoothed.dispose();
      this.#materials.local.dispose();
      this.#materials = null;
    }
  }

  /**
   * True while every outline child still hangs under its mesh, every mesh is still part of the
   * render object with the geometry it was outlined with, and an empty attachment still has no
   * meshes to outline.
   */
  #intact(attached: Attached): boolean {
    const { object, children, sources, geometries } = attached;
    if (children.length === 0) {
      const scratch = this.#scratch;
      scratch.length = 0;
      outlinedMeshes(object, scratch);
      const empty = scratch.length === 0;
      scratch.length = 0;
      return empty;
    }
    for (let i = 0; i < children.length; i++) {
      if ((children[i] as { readonly parent?: unknown }).parent == null) return false;
      const source = sources[i];
      if (source.geometry !== geometries[i] || !isDescendant(source, object)) return false;
    }
    return true;
  }

  #attach(id: EntityId, object: Object3D, materials: OutlineMaterials): Attached {
    const meshes: Mesh[] = [];
    outlinedMeshes(object, meshes);
    const children: Object3D[] = [];
    const geometries: unknown[] = [];
    for (const mesh of meshes) {
      geometries.push(mesh.geometry);
      const child = isSkinnedMesh(mesh)
        ? createSkinnedHull(this.#three, mesh, materials.local)
        : new this.#three.Mesh(
          mesh.geometry,
          hasOutlineNormal(mesh) ? materials.smoothed : materials.local,
        );
      child.name = `${SELECTION_CHILD_PREFIX}${id}`;
      child.castShadow = false;
      child.receiveShadow = false;
      child.visible = this.#visible;
      mesh.add(child);
      children.push(child);
    }
    return { object, children, sources: meshes, geometries };
  }

  #detach(attached: Attached): void {
    for (const child of attached.children) child.removeFromParent();
  }
}
