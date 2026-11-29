/**
 * Assembles one procedural toy into a glTF document (M04 §11.6): one mesh with one primitive per
 * material, optional skin (the skinned mesh node is a sibling of the `root` joint under one group
 * node), morph targets named in the mesh extras `targetNames`, and clips.
 *
 * @module
 */

import { type Buffer, Document, type Mesh, type Node } from "@gltf-transform/core";
import { addClip, type ClipSpec } from "./toy_clips.ts";
import { type MeshPart, type Vec3Tuple, vertexCount } from "./toy_geometry.ts";
import { createToyMaterial, type ToyMaterialSpec } from "./toy_materials.ts";
import { buildSkeleton, type SkeletonSpec } from "./toy_skeleton.ts";

/** One primitive: its material and geometry. */
export interface ToyPrimitive {
  readonly material: ToyMaterialSpec;
  readonly part: MeshPart;
}

/** A morph target: the offset of every vertex, by primitive index and bind position. */
export interface ToyMorph {
  /** Target name (mesh extras `targetNames`). */
  readonly name: string;
  delta(primitive: number, x: number, y: number, z: number): Vec3Tuple;
}

/** Everything one toy file holds. */
export interface ToyModel {
  /** Mesh and group node name (the file stem, e.g. "char-windup-toy"). */
  readonly name: string;
  readonly primitives: readonly ToyPrimitive[];
  /** Skinned toys only; every part then carries joints and weights. */
  readonly skeleton?: SkeletonSpec;
  readonly morphs?: readonly ToyMorph[];
  readonly clips?: readonly ClipSpec[];
}

/** Morph deltas of one primitive (zeros where the target does not move it). */
function morphDeltas(morph: ToyMorph, primitive: number, part: MeshPart): Float32Array {
  const deltas = new Float32Array(part.positions.length);
  for (let i = 0; i < part.positions.length; i += 3) {
    const d = morph.delta(
      primitive,
      part.positions[i],
      part.positions[i + 1],
      part.positions[i + 2],
    );
    deltas[i] = d[0];
    deltas[i + 1] = d[1];
    deltas[i + 2] = d[2];
  }
  return deltas;
}

/** Normalized vertex weights (each group of four sums to 1). */
function normalizedWeights(weights: readonly number[]): Float32Array {
  const out = new Float32Array(weights.length);
  for (let i = 0; i < weights.length; i += 4) {
    const sum = weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3];
    for (let k = 0; k < 4; k++) out[i + k] = weights[i + k] / sum;
  }
  return out;
}

/** Creates the mesh with one primitive per material and the morph targets. */
function buildMesh(document: Document, buffer: Buffer, model: ToyModel): Mesh {
  const morphs = model.morphs ?? [];
  const mesh = document.createMesh(model.name);
  if (morphs.length > 0) {
    mesh.setWeights(morphs.map(() => 0)).setExtras({ targetNames: morphs.map((m) => m.name) });
  }
  model.primitives.forEach(({ material, part }, index) => {
    const accessor = (name: string, type: "SCALAR" | "VEC2" | "VEC3" | "VEC4", array: never) =>
      document.createAccessor(`${material.name}-${name}`).setType(type).setArray(array)
        .setBuffer(buffer);
    const indices = vertexCount(part) > 65535
      ? new Uint32Array(part.indices)
      : new Uint16Array(part.indices);
    const primitive = document.createPrimitive()
      .setMaterial(createToyMaterial(document, material))
      .setIndices(accessor("indices", "SCALAR", indices as never))
      .setAttribute(
        "POSITION",
        accessor("position", "VEC3", new Float32Array(part.positions) as never),
      )
      .setAttribute("NORMAL", accessor("normal", "VEC3", new Float32Array(part.normals) as never));
    if (part.uvs.length > 0) {
      primitive.setAttribute(
        "TEXCOORD_0",
        accessor("uv", "VEC2", new Float32Array(part.uvs) as never),
      );
    }
    if (model.skeleton !== undefined) {
      primitive
        .setAttribute("JOINTS_0", accessor("joints", "VEC4", new Uint8Array(part.joints) as never))
        .setAttribute(
          "WEIGHTS_0",
          accessor("weights", "VEC4", normalizedWeights(part.weights) as never),
        );
    }
    for (const morph of morphs) {
      const deltas = morphDeltas(morph, index, part);
      primitive.addTarget(
        document.createPrimitiveTarget(morph.name).setAttribute(
          "POSITION",
          accessor(`morph-${morph.name}`, "VEC3", deltas as never),
        ),
      );
    }
    mesh.addPrimitive(primitive);
  });
  return mesh;
}

/** Builds the glTF document of `model` (deterministic: same model, same document). */
export function buildToyDocument(model: ToyModel): Document {
  const document = new Document();
  const buffer = document.createBuffer("main");
  const mesh = buildMesh(document, buffer, model);
  const scene = document.createScene("scene");
  document.getRoot().setDefaultScene(scene);
  if (model.skeleton === undefined) {
    scene.addChild(document.createNode(model.name).setMesh(mesh));
    return document;
  }
  const skeleton = buildSkeleton(document, buffer, model.skeleton);
  const meshNode: Node = document.createNode(`${model.name}-mesh`).setMesh(mesh)
    .setSkin(skeleton.skin);
  scene.addChild(document.createNode(model.name).addChild(meshNode).addChild(skeleton.root));
  for (const clip of model.clips ?? []) addClip(document, buffer, skeleton, meshNode, clip);
  return document;
}
