/**
 * Toy Figures (M21 contract §15.1, PROC-35): the spec of a procedural toy character, the Toy Rig
 * bones, the swappable parts and the Generator output. Pure data and types; the `toyFigure@1`
 * Generator lives in the Generation Pool (`@toyart/procgen/generators`).
 *
 * @module
 */

import type { GeneratedMesh } from "../mesh/mesh_data.ts";

/** Body plan of a Toy Figure. */
export type ToyFigureArchetype = "humanoid" | "critter";

/** Every archetype. */
export const TOY_FIGURE_ARCHETYPES: readonly ToyFigureArchetype[] = Object.freeze([
  "humanoid",
  "critter",
]);

/** A slot a swappable part sits in. */
export type FigurePartSlot = "hat" | "hair" | "tool" | "backpack";

/** Everything that shapes one Toy Figure. */
export interface ToyFigureSpec {
  archetype: ToyFigureArchetype;
  /** 0.4–2.0 m (humanoid default 1.0, critter default 0.6). */
  height: number;
  /** Proportions, each 0–1 around the archetype default 0.5. */
  headScale: number;
  limbThickness: number;
  bodyRoundness: number;
  legLength: number;
  /** Parts from FIGURE_PARTS by slot; null = none. */
  parts: { hat: string | null; hair: string | null; tool: string | null; backpack: string | null };
  /** Palette Slot ids. */
  colors: { body: string; accent: string; skin: string; face: string };
  /** Face style: eye shape and mouth set. */
  face: { eyes: "dot" | "oval" | "button"; mouth: "smile" | "line" | "open" };
  /** 0–3; usually QualitySettings.figureDetail. */
  detail: number;
}

/** Bone names of the Toy Rig, parent before child. */
export const TOY_RIG_BONES: readonly string[] = Object.freeze([
  "root",
  "hips",
  "spine",
  "chest",
  "neck",
  "head",
  "upperArm-l",
  "hand-l",
  "upperArm-r",
  "hand-r",
  "upperLeg-l",
  "foot-l",
  "upperLeg-r",
  "foot-r",
]);

/** The swappable parts per slot (at least four each). */
export const FIGURE_PARTS: Readonly<Record<FigurePartSlot, readonly string[]>> = Object.freeze({
  hat: Object.freeze(["cap", "beanie", "straw-hat", "crown"]),
  hair: Object.freeze(["tuft", "bob", "bun", "pigtails"]),
  tool: Object.freeze(["wrench", "spoon", "flag", "lantern"]),
  backpack: Object.freeze(["satchel", "rucksack", "basket", "wind-up-key"]),
});

/** One bone of a generated figure: its parent index (−1 for the root) and rest position, m. */
export interface FigureBone {
  readonly name: string;
  readonly parent: number;
  readonly position: [number, number, number];
}

/** The output of `toyFigure@1`: a skinned toy mesh on the Toy Rig. */
export interface GeneratedFigure {
  /** Parts as M11 (with detail). */
  readonly mesh: GeneratedMesh;
  /** Per part, 4 bone indices per vertex. */
  readonly skinIndices: readonly Uint8Array[];
  /** Per part, 4 weights per vertex, summing to 1. */
  readonly skinWeights: readonly Float32Array[];
  readonly bones: readonly FigureBone[];
  /** Hips height, m, for retargeting. */
  readonly hipsHeight: number;
  /** Where the Face Decal sits on the head. */
  readonly faceQuad: {
    readonly bone: "head";
    readonly center: [number, number, number];
    readonly size: [number, number];
  };
  readonly triangles: number;
}
