/**
 * Mesh metadata for the Asset Manifest (M04 §10.3 `MeshMeta`, §11.4 material mapping): bind-pose
 * bounds in meters, triangles, bones, clip durations, morph names and the toy material of every
 * glTF material. Read from the source document before compression, so every value is in meters.
 *
 * @module
 */

import type { Document, Material, Node } from "@gltf-transform/core";
import type { MeshMeta } from "@toyart/assets";
import { dioramaPreset, MATERIAL_FAMILIES } from "@toyart/style";
import { transformMat4 } from "./vendor/gltf_transform/gl_matrix.ts";

/** Default material family when neither extras nor the name prefix name one (§11.4). */
export const DEFAULT_MATERIAL_FAMILY = "vinyl";

/** A glTF material mapped to the toy material: family, color (Palette Slot or #rrggbb) and notes. */
export interface ResolvedMaterial {
  readonly name: string;
  readonly family: string;
  readonly color: string;
  readonly map: boolean;
  /** Where family and color came from, and what is worth a warning. */
  readonly notes: readonly { readonly level: "info" | "warning"; readonly message: string }[];
}

/** Rounds to 1e-6 so float noise never reaches the manifest. */
export function roundMicro(value: number): number {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** sRGB hex (#rrggbb) of a linear channel triple. */
function linearToHex(rgb: readonly number[]): string {
  const channel = (linear: number) => {
    const clamped = Math.min(1, Math.max(0, linear));
    const srgb = clamped <= 0.0031308
      ? clamped * 12.92
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.round(srgb * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(rgb[0])}${channel(rgb[1])}${channel(rgb[2])}`;
}

/** `extras.toyart` of a material, when it is an object. */
function toyartExtras(material: Material): Record<string, unknown> {
  const extras = material.getExtras() as Record<string, unknown> | undefined;
  const toyart = extras !== undefined && Object.hasOwn(extras, "toyart") ? extras.toyart : null;
  return typeof toyart === "object" && toyart !== null ? toyart as Record<string, unknown> : {};
}

/**
 * Family: `extras.toyart.family`, else a `<family>_` name prefix, else vinyl. Color:
 * `extras.toyart.color` (a Palette Slot id), else the base color factor as #rrggbb (sRGB).
 */
export function resolveMaterial(material: Material): ResolvedMaterial {
  const notes: { level: "info" | "warning"; message: string }[] = [];
  const name = material.getName();
  const extras = toyartExtras(material);
  const families = MATERIAL_FAMILIES as readonly string[];
  let family = DEFAULT_MATERIAL_FAMILY;
  const prefix = name.includes("_") ? name.slice(0, name.indexOf("_")) : "";
  if (typeof extras.family === "string") {
    if (families.includes(extras.family)) family = extras.family;
    else {notes.push({
        level: "warning",
        message: `unknown family "${extras.family}", using vinyl`,
      });}
  } else if (families.includes(prefix)) {
    family = prefix;
    notes.push({ level: "info", message: `family "${prefix}" from the name prefix` });
  } else {
    notes.push({ level: "info", message: "no family in extras.toyart or the name prefix: vinyl" });
  }
  let color: string;
  const slots = dioramaPreset.palette.slots as Readonly<Record<string, string>>;
  if (typeof extras.color === "string") {
    color = extras.color;
    if (!Object.hasOwn(slots, color)) {
      notes.push({ level: "warning", message: `"${color}" is not a Palette Slot of the presets` });
    }
  } else {
    color = linearToHex(material.getBaseColorFactor());
    notes.push({
      level: "warning",
      message:
        `color ${color} from the base color factor does not follow palette swaps; set extras.toyart.color to a Palette Slot`,
    });
  }
  return { name, family, color, map: material.getBaseColorTexture() !== null, notes };
}

/** Nodes that draw a mesh, in document order. */
export function meshNodes(document: Document): Node[] {
  return document.getRoot().listNodes().filter((node) => node.getMesh() !== null);
}

/** Triangles drawn by every mesh node (TRIANGLES mode; strips and fans count n − 2). */
export function countTriangles(document: Document): number {
  let triangles = 0;
  for (const node of meshNodes(document)) {
    for (const primitive of node.getMesh()!.listPrimitives()) {
      const count = primitive.getIndices()?.getCount() ??
        primitive.getAttribute("POSITION")?.getCount() ?? 0;
      const mode = primitive.getMode();
      if (mode === 4) triangles += Math.floor(count / 3);
      else if (mode === 5 || mode === 6) triangles += Math.max(0, count - 2);
    }
  }
  return triangles;
}

/** Bind-pose bounds (meters, scene space): every mesh node's positions through its world matrix. */
export function bindPoseBounds(document: Document): MeshMeta["bounds"] {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const point = [0, 0, 0];
  for (const node of meshNodes(document)) {
    const world = node.getWorldMatrix();
    for (const primitive of node.getMesh()!.listPrimitives()) {
      const position = primitive.getAttribute("POSITION");
      if (position === null) continue;
      for (let i = 0; i < position.getCount(); i++) {
        transformMat4(point, position.getElement(i, point), world);
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], point[k]);
          max[k] = Math.max(max[k], point[k]);
        }
      }
    }
  }
  if (min[0] === Infinity) return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  const vec = (v: number[]) => ({ x: roundMicro(v[0]), y: roundMicro(v[1]), z: roundMicro(v[2]) });
  return { min: vec(min), max: vec(max) };
}

/** Morph target names of the first mesh with targets (mesh extras `targetNames`, else "target-<i>"). */
export function morphNames(document: Document): string[] {
  for (const mesh of document.getRoot().listMeshes()) {
    const count = mesh.listPrimitives()[0]?.listTargets().length ?? 0;
    if (count === 0) continue;
    const extras = mesh.getExtras() as { targetNames?: unknown };
    const names = Array.isArray(extras.targetNames) ? extras.targetNames : [];
    return Array.from(
      { length: count },
      (_, i) => typeof names[i] === "string" ? names[i] as string : `target-${i}`,
    );
  }
  return [];
}

/** Clip name -> duration (s, rounded to 0.1 ms): the largest sampler input time of each animation. */
export function clipDurations(document: Document): Record<string, { durationS: number }> {
  const clips: Record<string, { durationS: number }> = {};
  for (const animation of document.getRoot().listAnimations()) {
    let duration = 0;
    for (const sampler of animation.listSamplers()) {
      const input = sampler.getInput();
      if (input !== null) duration = Math.max(duration, input.getMax([0])[0]);
    }
    clips[animation.getName()] = { durationS: Math.round(duration * 1e4) / 1e4 };
  }
  return clips;
}

/** The complete MeshMeta of a source document. */
export function extractMeshMeta(document: Document): MeshMeta {
  const skin = document.getRoot().listSkins()[0];
  return {
    bounds: bindPoseBounds(document),
    triangles: countTriangles(document),
    skinned: skin !== undefined,
    bones: skin === undefined ? [] : skin.listJoints().map((joint) => joint.getName()),
    clips: clipDurations(document),
    morphs: morphNames(document),
    materials: document.getRoot().listMaterials().map((material) => {
      const { name, family, color, map } = resolveMaterial(material);
      return { name, family, color, map };
    }),
  };
}
