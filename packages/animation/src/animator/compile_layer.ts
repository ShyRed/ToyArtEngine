/**
 * Compiling one layer of an Animation Graph (M04 §13.2): states (clip, blend1d, blend2d) with their
 * clip indices, durations and `nativeSpeed`s, masks (TAE5012) and transitions with their
 * conditions; param references are checked (TAE5008), clips against the mesh (TAE5007). Problems
 * are collected in the shared {@link Compilation}; `compile_graph.ts` throws them as one TAE5009.
 *
 * @module
 */

import { didYouMean, type ValidationProblem } from "@toyart/core";
import type { MeshMeta } from "@toyart/assets";
import { animationErrors } from "../animation_errors.ts";
import type {
  AnimationGraphDocument,
  Blend1dPoint,
  Blend2dPoint,
  GraphLayer,
  GraphState,
} from "./animation_graph_document.ts";
import {
  type CompiledLayer,
  type CompiledParam,
  type CompiledState,
  type CompiledTransition,
  CONDITION_OPS,
  DEFAULT_FADE_S,
  MIN_CLIP_DURATION_S,
  PARAM_BOOLEAN,
  PARAM_NUMBER,
  PARAM_TRIGGER,
  STATE_BLEND1D,
  STATE_BLEND2D,
  STATE_CLIP,
} from "./compiled_graph.ts";

/** What the compiler reads of the mesh (a manifest entry's `meta`). */
export type GraphMeshMeta = Pick<MeshMeta, "bones" | "clips" | "morphs">;

/** Shared state of one compilation. */
export interface Compilation {
  readonly doc: Readonly<AnimationGraphDocument>;
  readonly meta: GraphMeshMeta;
  readonly problems: ValidationProblem[];
  readonly params: readonly CompiledParam[];
  readonly paramIndex: ReadonlyMap<string, number>;
  readonly clipNames: string[];
  readonly clipIndex: Map<string, number>;
}

/** A clip's duration from the meta, never below MIN_CLIP_DURATION_S. */
export function durationOf(meta: GraphMeshMeta, clip: string): number {
  const duration = Object.hasOwn(meta.clips, clip) ? meta.clips[clip].durationS : 0;
  return duration > MIN_CLIP_DURATION_S ? duration : MIN_CLIP_DURATION_S;
}

/** The index of a declared param of one of `kinds`, or -1 with a TAE5008 / kind problem. */
export function paramRef(
  c: Compilation,
  name: string,
  kinds: readonly number[],
  path: string,
): number {
  const index = c.paramIndex.get(name);
  if (index === undefined) {
    const error = animationErrors.unknownAnimatorParam({
      graph: String(c.doc.id),
      param: name,
      candidates: didYouMean(name, [...c.paramIndex.keys()]),
    });
    c.problems.push({ path, message: `${error.code}: ${error.what}` });
    return -1;
  }
  if (!kinds.includes(c.params[index].kind)) {
    c.problems.push({ path, message: `param "${name}" must be a number param here` });
    return -1;
  }
  return index;
}

/** The clip index of `clip` (registered on first use), with a TAE5007 problem when unknown. */
export function clipRef(c: Compilation, clip: string, path: string): number {
  if (!Object.hasOwn(c.meta.clips, clip)) {
    const error = animationErrors.unknownClip({
      graph: String(c.doc.id),
      clip,
      mesh: c.doc.model,
      candidates: didYouMean(clip, Object.keys(c.meta.clips)),
    });
    c.problems.push({ path, message: `${error.code}: ${error.what}` });
  }
  let index = c.clipIndex.get(clip);
  if (index === undefined) {
    index = c.clipNames.length;
    c.clipNames.push(clip);
    c.clipIndex.set(clip, index);
  }
  return index;
}

/** One compiled layer (problems go to `c.problems`). */
export function compileLayer(c: Compilation, layer: GraphLayer, path: string): CompiledLayer {
  const names = Object.keys(layer.states);
  const stateIndex = new Map(names.map((name, index) => [name, index]));
  const states = names.map((name) =>
    compileState(c, name, layer.states[name], `${path}.states.${name}`)
  );
  for (const [i, bone] of (layer.mask ?? []).entries()) {
    if (c.meta.bones.includes(bone)) continue;
    const error = animationErrors.unknownMaskBone({
      graph: String(c.doc.id),
      layer: layer.name,
      bone,
      mesh: c.doc.model,
      candidates: didYouMean(bone, c.meta.bones),
    });
    c.problems.push({ path: `${path}.mask[${i}]`, message: `${error.code}: ${error.what}` });
  }
  const weight = layer.weight ?? 1;
  const transitions = (layer.transitions ?? []).map((transition, i): CompiledTransition => {
    const at = `${path}.transitions[${i}]`;
    const when = transition.when ?? [];
    const conditionParams = new Int32Array(when.length);
    const conditionOps = new Int32Array(when.length);
    const conditionValues = new Float64Array(when.length);
    const triggers: number[] = [];
    when.forEach(([name, op, value], k) => {
      const where = `${at}.when[${k}]`;
      const index = paramRef(c, name, [PARAM_NUMBER, PARAM_BOOLEAN, PARAM_TRIGGER], where);
      conditionParams[k] = index;
      conditionOps[k] = CONDITION_OPS.indexOf(op);
      conditionValues[k] = typeof value === "boolean" ? (value ? 1 : 0) : value;
      if (index < 0) return;
      const kind = c.params[index].kind;
      if (kind === PARAM_TRIGGER) {
        if (op !== "==" || value !== true) {
          c.problems.push({
            path: where,
            message: `trigger "${name}" is written [name, "==", true]`,
          });
        }
        triggers.push(index);
      } else if ((kind === PARAM_BOOLEAN) !== (typeof value === "boolean")) {
        c.problems.push({
          path: where,
          message: `param "${name}" is a ${
            kind === PARAM_BOOLEAN ? "boolean" : "number"
          }; compare it with a ${kind === PARAM_BOOLEAN ? "boolean" : "number"}`,
        });
      }
    });
    return {
      from: transition.from === "*" ? -1 : stateIndex.get(transition.from) ?? 0,
      to: stateIndex.get(transition.to) ?? 0,
      conditionParams,
      conditionOps,
      conditionValues,
      triggers: Int32Array.from(triggers),
      atEnd: transition.atEnd === true,
      fadeS: transition.fadeS ?? DEFAULT_FADE_S,
    };
  });
  return {
    name: layer.name,
    additive: layer.blend === "additive",
    weight: typeof weight === "number" ? weight : 1,
    weightParam: typeof weight === "string"
      ? paramRef(c, weight, [PARAM_NUMBER], `${path}.weight`)
      : -1,
    mask: layer.mask === undefined ? null : [...layer.mask],
    entry: stateIndex.get(layer.entry) ?? 0,
    states,
    stateIndex,
    transitions,
  };
}

function compileState(
  c: Compilation,
  name: string,
  state: GraphState,
  path: string,
): CompiledState {
  const common = { name, loop: state.loop ?? true, speed: state.speed ?? 1 };
  if ("clip" in state) {
    const clip = clipRef(c, state.clip, `${path}.clip`);
    return {
      ...common,
      kind: STATE_CLIP,
      clips: Int32Array.of(clip),
      durations: Float64Array.of(durationOf(c.meta, state.clip)),
      nativeSpeeds: new Float64Array(1),
      xs: new Float64Array(0),
      ys: new Float64Array(0),
      paramX: -1,
      paramY: -1,
    };
  }
  const is1d = "blend1d" in state;
  const points: readonly (Blend1dPoint | Blend2dPoint)[] = is1d
    ? state.blend1d.points
    : state.blend2d.points;
  const blendPath = `${path}.${is1d ? "blend1d" : "blend2d"}`;
  const xs = new Float64Array(points.length);
  const ys = new Float64Array(is1d ? 0 : points.length);
  points.forEach((point, i) => {
    if (typeof point.at === "number") xs[i] = point.at;
    else {
      xs[i] = point.at[0];
      ys[i] = point.at[1];
    }
  });
  checkBlendPoints(c, is1d, xs, ys, blendPath);
  return {
    ...common,
    kind: is1d ? STATE_BLEND1D : STATE_BLEND2D,
    clips: Int32Array.from(
      points,
      (point, i) => clipRef(c, point.clip, `${blendPath}.points[${i}].clip`),
    ),
    durations: Float64Array.from(points, (point) => durationOf(c.meta, point.clip)),
    nativeSpeeds: Float64Array.from(points, (point) => point.nativeSpeed ?? 0),
    xs,
    ys,
    paramX: is1d
      ? paramRef(c, state.blend1d.param, [PARAM_NUMBER], `${blendPath}.param`)
      : paramRef(c, state.blend2d.x, [PARAM_NUMBER], `${blendPath}.x`),
    paramY: is1d ? -1 : paramRef(c, state.blend2d.y, [PARAM_NUMBER], `${blendPath}.y`),
  };
}

/** 1D: strictly ascending `at`; 2D: at least two points, no two equal. */
function checkBlendPoints(
  c: Compilation,
  is1d: boolean,
  xs: Float64Array,
  ys: Float64Array,
  path: string,
): void {
  if (is1d) {
    for (let i = 1; i < xs.length; i++) {
      if (!(xs[i] > xs[i - 1])) {
        c.problems.push({
          path: `${path}.points[${i}].at`,
          message: "1D blend points must be sorted by `at` without duplicates",
        });
      }
    }
    return;
  }
  for (let i = 0; i < xs.length; i++) {
    for (let j = 0; j < i; j++) {
      if (xs[i] === xs[j] && ys[i] === ys[j]) {
        c.problems.push({
          path: `${path}.points[${i}].at`,
          message: `2D blend point equals point ${j}`,
        });
      }
    }
  }
}
