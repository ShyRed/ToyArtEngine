/**
 * Animation Graph compilation (ANI-05, M04 §13.2): a graph document plus its mesh's manifest meta
 * become a {@link CompiledAnimationGraph}. Clip names must exist in `meta.clips` (TAE5007), mask
 * bones in `meta.bones` (TAE5012), the blink morph in `meta.morphs`, params used by states,
 * transitions and layer weights must be declared (TAE5008), sources must name registered Component
 * values; every problem is reported at once as one TAE5009.
 *
 * @module
 */

import { didYouMean, type RegistryView, type ValidationProblem } from "@toyart/core";
import { animationErrors } from "../animation_errors.ts";
import type { AnimationGraphDocument, GraphParam } from "./animation_graph_document.ts";
import {
  type CompiledAnimationGraph,
  type CompiledBlink,
  type CompiledClipEvents,
  type CompiledLayer,
  type CompiledParam,
  MAX_POSE_ROWS,
  PARAM_BOOLEAN,
  PARAM_NUMBER,
  PARAM_TRIGGER,
} from "./compiled_graph.ts";
import {
  clipRef,
  type Compilation,
  compileLayer,
  durationOf,
  type GraphMeshMeta,
} from "./compile_layer.ts";
import { compileParamSource } from "./param_sources.ts";
import { validateGraphStructure } from "./validate_graph_document.ts";

export type { GraphMeshMeta } from "./compile_layer.ts";

/** Compile `doc` against the mesh `meta` and the registry (param sources). Throws TAE5009. */
export function compileAnimationGraph(
  doc: Readonly<AnimationGraphDocument>,
  meta: GraphMeshMeta,
  registry: RegistryView,
): CompiledAnimationGraph {
  const graph = String(doc.id);
  const structural: ValidationProblem[] = [];
  validateGraphStructure(doc as unknown as Record<string, unknown>, structural);
  if (structural.length > 0) {
    throw animationErrors.invalidAnimationGraph({ graph, count: structural.length }, structural);
  }
  const problems: ValidationProblem[] = [];
  const params = compileParams(doc, registry, problems);
  const paramIndex = new Map(params.map((param, index) => [param.name, index]));
  const c: Compilation = {
    doc,
    meta,
    problems,
    params,
    paramIndex,
    clipNames: [],
    clipIndex: new Map(),
  };
  const layers = doc.layers.map((layer, index) => compileLayer(c, layer, `layers[${index}]`));
  checkRowBudget(c, layers);
  const events = compileEvents(c);
  const blink = compileBlink(c);
  if (problems.length > 0) {
    throw animationErrors.invalidAnimationGraph({ graph, count: problems.length }, problems);
  }
  const clipDurations = new Float64Array(c.clipNames.length);
  c.clipNames.forEach((clip, i) => clipDurations[i] = durationOf(meta, clip));
  return {
    id: graph,
    document: doc,
    clipNames: c.clipNames,
    morphNames: blink === null ? [] : [blink.morph],
    layerMasks: layers.map((layer) => layer.mask),
    layerAdditive: layers.map((layer) => layer.additive),
    params,
    paramIndex,
    paramNames: params.map((param) => param.name),
    layers,
    clipDurations,
    events: c.clipNames.map((_, i) => events.get(i) ?? null),
    blink,
  };
}

function compileParams(
  doc: Readonly<AnimationGraphDocument>,
  registry: RegistryView,
  problems: ValidationProblem[],
): CompiledParam[] {
  return Object.entries(doc.params).map(([name, param]: [string, GraphParam]) => {
    const kind = param.kind === "boolean"
      ? PARAM_BOOLEAN
      : param.kind === "trigger"
      ? PARAM_TRIGGER
      : PARAM_NUMBER;
    let defaultValue = 0;
    let source = null;
    if (param.kind === "boolean") defaultValue = param.default === true ? 1 : 0;
    else if (param.kind !== "trigger") defaultValue = param.default ?? 0;
    if (param.kind !== "trigger" && param.source !== undefined) {
      source = compileParamSource(
        registry,
        {
          path: param.source,
          kind: param.kind === "boolean" ? "boolean" : "number",
          ...("measure" in param && param.measure !== undefined ? { measure: param.measure } : {}),
          ...("equals" in param && param.equals !== undefined ? { equals: param.equals } : {}),
        },
        `params.${name}.source`,
        problems,
      );
    }
    return { name, kind, defaultValue, source };
  });
}

/**
 * The pose rows a layer can need at once: its largest state, or a crossfade's target plus the
 * largest state it can fade out of. The sum over layers must fit MAX_POSE_ROWS.
 */
function checkRowBudget(c: Compilation, layers: readonly CompiledLayer[]): void {
  let total = 0;
  for (const layer of layers) {
    const points = layer.states.map((state) => state.clips.length);
    let need = Math.max(...points);
    for (const transition of layer.transitions) {
      const from = transition.from >= 0
        ? points[transition.from]
        : Math.max(0, ...points.filter((_, i) => i !== transition.to));
      need = Math.max(need, points[transition.to] + from);
    }
    total += need;
  }
  if (total > MAX_POSE_ROWS) {
    c.problems.push({
      path: "layers",
      message:
        `the graph needs up to ${total} pose rows at once (blend points of crossfading states, summed over layers); animatorPose holds ${MAX_POSE_ROWS}`,
    });
  }
}

/**
 * Event names: camelCase, optionally after one camelCase namespace and a dot (M21 §15.4: the
 * `face.<expression>` events of Toy Figures).
 */
const EVENT_NAME = /^([a-z][a-zA-Z0-9]*\.)?[a-z][a-zA-Z0-9]*$/;

function compileEvents(c: Compilation): Map<number, CompiledClipEvents> {
  const byClip = new Map<number, { time: number; name: string }[]>();
  (c.doc.events ?? []).forEach((event, i) => {
    const clip = clipRef(c, event.clip, `events[${i}].clip`);
    if (!EVENT_NAME.test(event.name)) {
      c.problems.push({
        path: `events[${i}].name`,
        message: 'event names are camelCase ("footstep"), optionally namespaced ("face.happy")',
      });
    }
    const list = byClip.get(clip) ?? [];
    list.push({ time: event.timeS, name: event.name });
    byClip.set(clip, list);
  });
  const events = new Map<number, CompiledClipEvents>();
  for (const [clip, list] of byClip) {
    list.sort((a, b) => a.time - b.time);
    events.set(clip, {
      times: Float64Array.from(list, (event) => event.time),
      names: list.map((event) => event.name),
    });
  }
  return events;
}

function compileBlink(c: Compilation): CompiledBlink | null {
  const blink = c.doc.blink;
  if (blink === undefined) return null;
  if (!c.meta.morphs.includes(blink.morph)) {
    const candidates = didYouMean(blink.morph, c.meta.morphs);
    const hint = candidates.length === 0 ? "" : ` (did you mean "${candidates.join('", "')}"?)`;
    c.problems.push({
      path: "blink.morph",
      message: `mesh "${c.doc.model}" has no morph target "${blink.morph}"${hint}`,
    });
  }
  const interval = blink.intervalS ?? [2, 6];
  if (!(interval[0] <= interval[1])) {
    c.problems.push({ path: "blink.intervalS", message: "expected [min, max] with min <= max" });
  }
  return {
    morph: blink.morph,
    morphSlot: 0,
    intervalMinS: interval[0],
    intervalMaxS: interval[1],
    closedS: blink.closedS ?? 0.12,
  };
}
