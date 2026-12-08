/**
 * The built-in Toy Figure Animation Graph `anim.toy-figure` and the built-in mesh meta
 * `mesh.toy-figure` it compiles against (M21 contract §15.3, §15.4). The mesh meta takes the clip
 * lengths from `TOY_FIGURE_CLIP_DURATIONS`, so registering the graph at setup does not load the
 * keyframe data of `TOY_FIGURE_CLIPS`.
 *
 * Layers:
 *
 * 1. `locomotion` (override, whole body): a speed blend idle → walk → run (`speed`, m/s, with
 *    native speeds), jump (`grounded` false while `verticalSpeed` > 0.5), fall and land.
 * 2. `carry` (override on both arms, weight = the number param `carrying`, 0 or 1): arms held
 *    forward.
 * 3. `action` (additive, whole body): `hurt`, `victory` and `interact` on their triggers, and
 *    `talk` while `talking`. Its resting state holds `idle` at 0 s, which adds nothing (an
 *    additive layer adds the delta to its clip's first key), so a `talk` row is only written
 *    while the figure talks (`faceExpressionSystem` flaps the mouth on it).
 *
 * Clip events switch the Face Decal: `face.hurt`, `face.happy` (victory, interact) and
 * `face.surprised` (fall).
 *
 * - Implementation note (F): besides the contract's params (`speed`, `grounded`,
 *   `verticalSpeed`, `carrying`, `talking`), the graph declares the triggers `hurt`, `victory`
 *   and `interact`: an action state needs a param to start it. `carrying` is a number param
 *   because it is the carry layer's weight.
 *
 * @module
 */

import type { MeshMeta } from "@toyart/assets";
import type { AnimationGraphDocument } from "../animator/animation_graph_document.ts";
import { TOY_FIGURE_CLIP_DURATIONS } from "./toy_figure_clip_durations.ts";
import { TOY_FIGURE_GRAPH_ID } from "./toy_figure_graph.ts";
import { TOY_FIGURE_MESH_ID, TOY_FIGURE_RIG_BONES } from "./toy_figure_rig.ts";

/** The parts of a mesh meta a graph compiles against. */
export type ToyFigureMeshMeta = Pick<MeshMeta, "bones" | "clips" | "morphs">;

/** The built-in mesh meta `mesh.toy-figure`: the Toy Rig, every shared clip, no morphs. */
export function toyFigureMeshMeta(): ToyFigureMeshMeta {
  const clips: Record<string, { durationS: number }> = {};
  for (const [name, durationS] of Object.entries(TOY_FIGURE_CLIP_DURATIONS)) {
    clips[name] = { durationS };
  }
  return { bones: [...TOY_FIGURE_RIG_BONES], clips, morphs: [] };
}

/** Walk and run speeds (m/s) at which the feet do not slide on a 1 m figure (TUNED). */
const WALK_SPEED = 1.5;
const RUN_SPEED = 4;

const GRAPH: AnimationGraphDocument = {
  type: "animationGraph",
  formatVersion: 1,
  id: TOY_FIGURE_GRAPH_ID,
  doc: "Toy Figure locomotion, carrying, actions and Face Decal events on the shared clip set.",
  model: TOY_FIGURE_MESH_ID,
  params: {
    speed: { default: 0 },
    grounded: { kind: "boolean", default: true },
    verticalSpeed: { default: 0 },
    carrying: { default: 0 },
    talking: { kind: "boolean", default: false },
    hurt: { kind: "trigger" },
    victory: { kind: "trigger" },
    interact: { kind: "trigger" },
  },
  layers: [
    {
      name: "locomotion",
      entry: "locomotion",
      states: {
        locomotion: {
          blend1d: {
            param: "speed",
            points: [
              { clip: "idle", at: 0 },
              { clip: "walk", at: WALK_SPEED, nativeSpeed: WALK_SPEED },
              { clip: "run", at: RUN_SPEED, nativeSpeed: RUN_SPEED },
            ],
          },
        },
        jump: { clip: "jump", loop: false },
        fall: { clip: "fall" },
        land: { clip: "land", loop: false },
      },
      transitions: [
        {
          from: "locomotion",
          to: "jump",
          when: [["grounded", "==", false], ["verticalSpeed", ">", 0.5]],
          fadeS: 0.06,
        },
        { from: "locomotion", to: "fall", when: [["grounded", "==", false]], fadeS: 0.15 },
        { from: "jump", to: "land", when: [["grounded", "==", true]], fadeS: 0.05 },
        { from: "jump", to: "fall", atEnd: true, fadeS: 0.12 },
        { from: "fall", to: "land", when: [["grounded", "==", true]], fadeS: 0.05 },
        { from: "land", to: "locomotion", atEnd: true, fadeS: 0.12 },
      ],
    },
    {
      name: "carry",
      weight: "carrying",
      mask: ["upperArm-l", "upperArm-r"],
      entry: "carry",
      states: { carry: { clip: "carry" } },
    },
    {
      name: "action",
      blend: "additive",
      entry: "rest",
      states: {
        rest: { clip: "idle", speed: 0 },
        talk: { clip: "talk" },
        hurt: { clip: "hurt", loop: false },
        victory: { clip: "victory", loop: false },
        interact: { clip: "interact", loop: false },
      },
      transitions: [
        { from: "*", to: "hurt", when: [["hurt", "==", true]], fadeS: 0.04 },
        { from: "*", to: "victory", when: [["victory", "==", true]], fadeS: 0.1 },
        { from: "*", to: "interact", when: [["interact", "==", true]], fadeS: 0.1 },
        { from: "rest", to: "talk", when: [["talking", "==", true]], fadeS: 0.2 },
        { from: "talk", to: "rest", when: [["talking", "==", false]], fadeS: 0.2 },
        { from: "hurt", to: "rest", atEnd: true, fadeS: 0.15 },
        { from: "victory", to: "rest", atEnd: true, fadeS: 0.2 },
        { from: "interact", to: "rest", atEnd: true, fadeS: 0.15 },
      ],
    },
  ],
  events: [
    { clip: "hurt", timeS: 0.01, name: "face.hurt" },
    { clip: "victory", timeS: 0.01, name: "face.happy" },
    { clip: "interact", timeS: 0.05, name: "face.happy" },
    { clip: "fall", timeS: 0.01, name: "face.surprised" },
  ],
};

/** The built-in graph `anim.toy-figure` (see the module doc). */
export const TOY_FIGURE_GRAPH: Readonly<AnimationGraphDocument> = Object.freeze(GRAPH);
