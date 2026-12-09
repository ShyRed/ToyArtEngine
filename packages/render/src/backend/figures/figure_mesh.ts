/**
 * A generated Toy Figure as a model Asset (M21 contract §15.2): the same {@link LoadedModelAsset}
 * a skinned glTF mesh loads into, so model slots, toy materials, skinned outline hulls and the
 * pose sampler treat it like any skinned model.
 *
 * - One `SkinnedMesh` primitive per (part, Palette Slot): the part's vertex attributes are shared,
 *   each primitive has its own index (the triangles of that slot). Its material meta is
 *   `{ family: part.family, color: slot }`, so the toy material is keyed as for an imported mesh.
 * - The bones are the figure's Toy Rig (rest pose = bind pose); every primitive binds one
 *   `Skeleton`. `instantiate()` builds fresh bones and meshes over the same geometries.
 * - `outlineNormal` and `toyBindPosition` are added once, like the `mesh` loader does; `toyDetail`
 *   is the part's mesh detail.
 * - Clips are the retargeted shared clips, as plain `AnimationClip`-shaped objects with
 *   `<bone>.quaternion` and `hips.position` tracks.
 *
 * @module
 */

import type { GeneratedFigure } from "@toyart/procgen";
import type { ToyFigureClip, ToyFigureModel } from "../../figures/toy_figure_models.ts";
import type { LoadedModelAsset } from "../assets/model_asset.ts";
import { MATERIAL_INDEX_KEY } from "../assets/model_asset.ts";
import { TOY_DETAIL_ATTRIBUTE } from "../materials/toy_attributes.ts";
import { addBindPositions } from "../models/bind_position.ts";
import { addOutlineNormals } from "../outline/smooth_normals.ts";
import type { BufferAttribute, ThreeModule } from "../three_types.ts";
import {
  type AnimationClip,
  type AnyAttribute,
  INTERPOLATE_LINEAR,
  type KeyframeTrack,
  type ModelGeometry,
  type SkinnedMesh,
  type TraversableObject,
} from "../three_types_skinning.ts";
import {
  type FigureBoneObject,
  type FigureGroup,
  figureThree,
  type FigureThreeModule,
} from "./figure_three.ts";

/** A figure model Asset plus what releasing it frees. */
export interface FigureAsset extends LoadedModelAsset {
  /** The primitives' geometries (shared by every instance). */
  readonly geometries: readonly ModelGeometry[];
  /** Frees the geometries (the materials belong to the toy material cache). */
  dispose(): void;
}

/** One primitive of the template: its geometry and material index. */
interface FigurePrimitive {
  readonly geometry: ModelGeometry;
  readonly materialIndex: number;
}

/** Builds the model Asset of one generated figure (see the module doc). */
export function buildFigureAsset(three: ThreeModule, model: ToyFigureModel): FigureAsset {
  const t = figureThree(three);
  const figure = model.figure;
  const materials: { name: string; family: string; color: string; map: boolean }[] = [];
  const primitives: FigurePrimitive[] = [];
  figure.mesh.parts.forEach((part, partIndex) => {
    const shared = sharedAttributes(t, figure, partIndex);
    const bySlot = trianglesBySlot(part.indices, part.slotIndices, part.slots.length);
    bySlot.forEach((indices, slotIndex) => {
      if (indices.length === 0) return;
      const geometry = new t.BufferGeometry() as unknown as ModelGeometry;
      for (const [name, attribute] of Object.entries(shared)) {
        geometry.setAttribute(name, attribute);
      }
      geometry.setIndex(new t.BufferAttribute(indices, 1));
      materials.push({
        name: `${part.family}_${part.slots[slotIndex]}`,
        family: part.family,
        color: part.slots[slotIndex],
        map: false,
      });
      primitives.push({ geometry, materialIndex: materials.length - 1 });
    });
  });
  for (const primitive of primitives) addOutlineNormals(three, primitive.geometry);
  const instantiate = (): TraversableObject => buildScene(t, figure, primitives);
  const scene = instantiate();
  const bounds = addBindPositions(three, scene, figure.mesh.bounds);
  restoreDetail(t, figure, primitives);
  const clips = new Map<string, AnimationClip>();
  for (const clip of model.clips) clips.set(clip.name, animationClip(clip));
  const geometries = primitives.map((primitive) => primitive.geometry);
  return {
    scene,
    skinned: true,
    clips,
    boneNames: figure.bones.map((bone) => bone.name),
    morphNames: [],
    bounds: { min: { ...bounds.min }, max: { ...bounds.max } },
    materials,
    gpuBytes: gpuBytesOf(figure),
    geometries,
    // The bind positions and outline normals live on the shared geometries.
    instantiate,
    dispose() {
      for (const geometry of geometries) geometry.dispose();
    },
  };
}

/** The part's vertex attributes, shared by its slot primitives. */
function sharedAttributes(
  t: FigureThreeModule,
  figure: GeneratedFigure,
  partIndex: number,
): Record<string, AnyAttribute & BufferAttribute> {
  const part = figure.mesh.parts[partIndex];
  return {
    position: new t.BufferAttribute(part.positions, 3),
    normal: new t.BufferAttribute(part.normals, 3),
    uv: new t.BufferAttribute(part.uvs, 2),
    skinIndex: new t.BufferAttribute(Uint16Array.from(figure.skinIndices[partIndex]), 4),
    skinWeight: new t.BufferAttribute(figure.skinWeights[partIndex], 4),
  };
}

/** The part's triangles grouped by the Palette Slot of their first vertex. */
function trianglesBySlot(
  indices: Uint32Array,
  slotIndices: Uint8Array,
  slotCount: number,
): Uint32Array[] {
  const counts = new Uint32Array(slotCount);
  for (let i = 0; i < indices.length; i += 3) counts[slotIndices[indices[i]]] += 3;
  const lists = Array.from(counts, (count) => new Uint32Array(count));
  const fill = new Uint32Array(slotCount);
  for (let i = 0; i < indices.length; i += 3) {
    const slot = slotIndices[indices[i]];
    const list = lists[slot];
    list[fill[slot]++] = indices[i];
    list[fill[slot]++] = indices[i + 1];
    list[fill[slot]++] = indices[i + 2];
  }
  return lists;
}

/** A fresh bone hierarchy and one skinned mesh per primitive, bound to one skeleton. */
function buildScene(
  t: FigureThreeModule,
  figure: GeneratedFigure,
  primitives: readonly FigurePrimitive[],
): TraversableObject {
  const root = new t.Group() as FigureGroup;
  root.name = "toy-figure";
  const bones: FigureBoneObject[] = figure.bones.map((spec) => {
    const bone = new t.Bone();
    bone.name = spec.name;
    bone.position.set(spec.position[0], spec.position[1], spec.position[2]);
    return bone;
  });
  figure.bones.forEach((spec, index) => {
    if (spec.parent < 0) root.add(bones[index]);
    else bones[spec.parent].add(bones[index]);
  });
  root.updateMatrixWorld(true);
  const skeleton = new t.Skeleton(bones);
  const placeholder = new t.MeshBasicNodeMaterial();
  for (const primitive of primitives) {
    const mesh = new t.SkinnedMesh(primitive.geometry, placeholder) as SkinnedMesh;
    mesh.name = `toy-figure-${primitive.materialIndex}`;
    mesh.userData[MATERIAL_INDEX_KEY] = primitive.materialIndex;
    root.add(mesh);
    mesh.bind(skeleton);
  }
  return root;
}

/** Puts the parts' mesh detail back on `toyDetail` (the bind position step writes a neutral one). */
function restoreDetail(
  t: FigureThreeModule,
  figure: GeneratedFigure,
  primitives: readonly FigurePrimitive[],
): void {
  const byPosition = new Map<unknown, Float32Array>();
  for (const part of figure.mesh.parts) byPosition.set(part.positions, part.detail);
  for (const primitive of primitives) {
    const positions = (primitive.geometry.getAttribute("position") as { array?: unknown }).array;
    const detail = byPosition.get(positions);
    if (detail !== undefined) {
      primitive.geometry.setAttribute(TOY_DETAIL_ATTRIBUTE, new t.BufferAttribute(detail, 4));
    }
  }
}

/** A retargeted clip as the pose sampler reads glTF clips. */
function animationClip(clip: ToyFigureClip): AnimationClip {
  const tracks: KeyframeTrack[] = clip.tracks.map((track) => ({
    name: `${track.bone}.${track.property}`,
    times: track.times,
    values: track.values,
    getInterpolation: () => INTERPOLATE_LINEAR,
  }));
  return { name: clip.name, duration: clip.durationS, tracks };
}

/** Estimated GPU bytes: vertex attributes (position, normal, uv, outline, bind, detail, skin) and indices. */
function gpuBytesOf(figure: GeneratedFigure): number {
  let bytes = 0;
  for (const part of figure.mesh.parts) {
    const vertices = part.positions.length / 3;
    bytes += vertices * (12 + 12 + 8 + 12 + 12 + 16 + 8 + 16) + part.indices.byteLength;
  }
  return bytes;
}
