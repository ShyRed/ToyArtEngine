/**
 * Structural checks of an Animation Graph body (M04 §13.2, the §3.2 implementation note): the
 * `params` and `layers` keys, whose unions core `Fields` cannot express. Reports every problem at
 * once (unknown keys included, D2) and never throws. Mesh and registry checks (clips, bones, morphs,
 * sources) are the compiler's (`compile_graph.ts`).
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { CONDITION_OPS, MAX_LAYERS } from "./compiled_graph.ts";

/** Param and layer names: camelCase-like, short. */
const NAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;
const MEASURES = ["value", "length", "lengthXZ", "x", "y", "z"];
const PARAM_KEYS: Readonly<Record<string, readonly string[]>> = {
  number: ["kind", "default", "source", "measure"],
  boolean: ["kind", "default", "source", "equals"],
  trigger: ["kind"],
};
const LAYER_KEYS = ["name", "blend", "weight", "mask", "entry", "states", "transitions"];
const STATE_KEYS = ["clip", "blend1d", "blend2d", "loop", "speed"];
const TRANSITION_KEYS = ["from", "to", "when", "atEnd", "fadeS"];

type Problems = ValidationProblem[];
type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function push(problems: Problems, path: string, message: string): void {
  problems.push({ path, message });
}

/** Problems for every key of `value` not in `allowed`. */
function checkKeys(
  value: Json,
  allowed: readonly string[],
  path: string,
  problems: Problems,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      push(problems, `${path}.${key}`, `unknown key "${key}" (allowed: ${allowed.join(", ")})`);
    }
  }
}

function checkString(value: unknown, path: string, problems: Problems, maxLength = 64): boolean {
  if (typeof value === "string" && value.length > 0 && value.length <= maxLength) return true;
  push(problems, path, `expected a non-empty string of at most ${maxLength} characters`);
  return false;
}

function checkNumber(value: unknown, path: string, problems: Problems, min: number, max: number) {
  if (typeof value === "number" && Number.isFinite(value) && value >= min && value <= max) return;
  push(problems, path, `expected a number in [${min}, ${max}]`);
}

/** Validates `body.params` and `body.layers` (the keys the format's `fields` leave out). */
export function validateGraphStructure(body: Readonly<Json>, problems: Problems): void {
  const params = body.params;
  if (!isRecord(params)) push(problems, "params", "expected an object of params");
  else for (const [name, param] of Object.entries(params)) validateParam(name, param, problems);
  const layers = body.layers;
  if (!Array.isArray(layers) || layers.length < 1 || layers.length > MAX_LAYERS) {
    push(problems, "layers", `expected a list of 1..${MAX_LAYERS} layers`);
    return;
  }
  const names = new Set<string>();
  layers.forEach((layer, index) => {
    const path = `layers[${index}]`;
    if (!isRecord(layer)) return push(problems, path, "expected a layer object");
    validateLayer(layer, path, problems);
    if (typeof layer.name === "string") {
      if (names.has(layer.name)) push(problems, `${path}.name`, `duplicate layer "${layer.name}"`);
      names.add(layer.name);
    }
  });
}

function validateParam(name: string, param: unknown, problems: Problems): void {
  const path = `params.${name}`;
  if (!NAME_PATTERN.test(name)) {
    push(problems, path, "param names start with a letter: letters, digits, _ or -, at most 32");
  }
  if (!isRecord(param)) return push(problems, path, "expected a param object");
  const kind = param.kind ?? "number";
  if (typeof kind !== "string" || !Object.hasOwn(PARAM_KEYS, kind)) {
    return push(problems, `${path}.kind`, 'expected "number", "boolean" or "trigger"');
  }
  checkKeys(param, PARAM_KEYS[kind], path, problems);
  if (param.source !== undefined) checkString(param.source, `${path}.source`, problems, 200);
  if (kind === "number") {
    if (param.default !== undefined) {
      checkNumber(param.default, `${path}.default`, problems, -1e9, 1e9);
    }
    if (param.measure !== undefined && !MEASURES.includes(param.measure as string)) {
      push(problems, `${path}.measure`, `expected one of ${MEASURES.join(", ")}`);
    }
    if (param.measure !== undefined && param.source === undefined) {
      push(problems, `${path}.measure`, '"measure" needs a "source"');
    }
  } else if (kind === "boolean") {
    if (param.default !== undefined && typeof param.default !== "boolean") {
      push(problems, `${path}.default`, "expected a boolean");
    }
    if (param.equals !== undefined) {
      if (checkString(param.equals, `${path}.equals`, problems) && param.source === undefined) {
        push(problems, `${path}.equals`, '"equals" needs a "source"');
      }
    }
  }
}

function validateLayer(layer: Json, path: string, problems: Problems): void {
  checkKeys(layer, LAYER_KEYS, path, problems);
  checkString(layer.name, `${path}.name`, problems, 32);
  if (layer.blend !== undefined && layer.blend !== "override" && layer.blend !== "additive") {
    push(problems, `${path}.blend`, 'expected "override" or "additive"');
  }
  if (layer.weight !== undefined && typeof layer.weight !== "string") {
    checkNumber(layer.weight, `${path}.weight`, problems, 0, 1);
  }
  if (layer.mask !== undefined) {
    if (!Array.isArray(layer.mask) || layer.mask.length === 0) {
      push(problems, `${path}.mask`, "expected a non-empty list of bone names");
    } else layer.mask.forEach((bone, i) => checkString(bone, `${path}.mask[${i}]`, problems));
  }
  const states = layer.states;
  if (!isRecord(states) || Object.keys(states).length === 0) {
    push(problems, `${path}.states`, "expected an object with at least one state");
  } else {
    for (const [name, state] of Object.entries(states)) {
      validateState(name, state, `${path}.states.${name}`, problems);
    }
  }
  const stateNames = isRecord(states) ? Object.keys(states) : [];
  if (checkString(layer.entry, `${path}.entry`, problems, 32) && isRecord(states)) {
    if (!Object.hasOwn(states, layer.entry as string)) {
      push(
        problems,
        `${path}.entry`,
        `no state "${layer.entry}" (states: ${stateNames.join(", ")})`,
      );
    }
  }
  if (layer.transitions === undefined) return;
  if (!Array.isArray(layer.transitions)) {
    return push(problems, `${path}.transitions`, "expected a list of transitions");
  }
  layer.transitions.forEach((transition, i) =>
    validateTransition(transition, `${path}.transitions[${i}]`, stateNames, problems)
  );
}

function validateState(name: string, state: unknown, path: string, problems: Problems): void {
  if (name.length > 32) push(problems, path, "state names have at most 32 characters");
  if (!isRecord(state)) return push(problems, path, "expected a state object");
  checkKeys(state, STATE_KEYS, path, problems);
  const kinds = ["clip", "blend1d", "blend2d"].filter((key) => state[key] !== undefined);
  if (kinds.length !== 1) {
    push(problems, path, 'a state has exactly one of "clip", "blend1d" or "blend2d"');
  }
  if (state.loop !== undefined && typeof state.loop !== "boolean") {
    push(problems, `${path}.loop`, "expected a boolean");
  }
  if (state.speed !== undefined) checkNumber(state.speed, `${path}.speed`, problems, 0, 10);
  if (state.clip !== undefined) checkString(state.clip, `${path}.clip`, problems, 48);
  if (state.blend1d !== undefined) validateBlend(state.blend1d, `${path}.blend1d`, 1, problems);
  if (state.blend2d !== undefined) validateBlend(state.blend2d, `${path}.blend2d`, 2, problems);
}

function validateBlend(blend: unknown, path: string, dims: 1 | 2, problems: Problems): void {
  if (!isRecord(blend)) return push(problems, path, "expected a blend object");
  checkKeys(blend, dims === 1 ? ["param", "points"] : ["x", "y", "points"], path, problems);
  if (dims === 1) checkString(blend.param, `${path}.param`, problems, 32);
  else {
    checkString(blend.x, `${path}.x`, problems, 32);
    checkString(blend.y, `${path}.y`, problems, 32);
  }
  const points = blend.points;
  if (!Array.isArray(points) || points.length < (dims === 1 ? 1 : 2)) {
    push(problems, `${path}.points`, `expected a list of at least ${dims === 1 ? 1 : 2} points`);
    return;
  }
  points.forEach((point, i) => {
    const at = `${path}.points[${i}]`;
    if (!isRecord(point)) return push(problems, at, "expected a point object");
    checkKeys(point, ["clip", "at", "nativeSpeed"], at, problems);
    checkString(point.clip, `${at}.clip`, problems, 48);
    if (dims === 1) checkNumber(point.at, `${at}.at`, problems, -1e6, 1e6);
    else if (
      !Array.isArray(point.at) || point.at.length !== 2 ||
      !point.at.every((value) => typeof value === "number" && Number.isFinite(value))
    ) push(problems, `${at}.at`, "expected [x, y]");
    if (point.nativeSpeed !== undefined) {
      if (typeof point.nativeSpeed !== "number" || !(point.nativeSpeed > 0)) {
        push(problems, `${at}.nativeSpeed`, "expected a number > 0");
      }
    }
  });
}

function validateTransition(
  transition: unknown,
  path: string,
  stateNames: readonly string[],
  problems: Problems,
): void {
  if (!isRecord(transition)) return push(problems, path, "expected a transition object");
  checkKeys(transition, TRANSITION_KEYS, path, problems);
  const known = (name: unknown, key: string, star: boolean) => {
    if (!checkString(name, `${path}.${key}`, problems, 32)) return;
    if (star && name === "*") return;
    if (stateNames.length > 0 && !stateNames.includes(name as string)) {
      push(problems, `${path}.${key}`, `no state "${name}" (states: ${stateNames.join(", ")})`);
    }
  };
  known(transition.from, "from", true);
  known(transition.to, "to", false);
  if (transition.atEnd !== undefined && typeof transition.atEnd !== "boolean") {
    push(problems, `${path}.atEnd`, "expected a boolean");
  }
  if (transition.fadeS !== undefined) {
    checkNumber(transition.fadeS, `${path}.fadeS`, problems, 0, 10);
  }
  if (transition.when === undefined) return;
  if (!Array.isArray(transition.when)) return push(problems, `${path}.when`, "expected a list");
  transition.when.forEach((condition, i) => {
    const at = `${path}.when[${i}]`;
    if (
      !Array.isArray(condition) || condition.length !== 3 || typeof condition[0] !== "string" ||
      !(CONDITION_OPS as readonly unknown[]).includes(condition[1]) ||
      (typeof condition[2] !== "boolean" &&
        (typeof condition[2] !== "number" || !Number.isFinite(condition[2])))
    ) {
      push(problems, at, `expected [param, op, value] with op one of ${CONDITION_OPS.join(" ")}`);
    }
  });
}
