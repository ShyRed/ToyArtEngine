/**
 * Deno lint plugin with the rule `toyart/no-nondeterminism-in-tick` (invariant 4 of the M01
 * contract): Tick-phase Systems use only `ctx.dt`, `ctx.time`, `ctx.random`, Resources and Component
 * data, never `Date.now()`, `performance.now()`, `new Date()` or `Math.random()`.
 *
 * The rule reports those calls anywhere inside (a) the `run` of a `defineSystem({...})` call whose
 * `phase` is absent or "preTick"/"tick"/"postTick", and (b) function values of a `systems: {...}`
 * object literal passed to `definePlugin` or `defineBehavior` (bare-function Systems run in `tick`).
 * It is syntactic: it does not follow calls into helpers, and a `phase` that is not a string literal
 * counts as a frame phase (not reported).
 *
 * Silence a deliberate use with `// deno-lint-ignore toyart/no-nondeterminism-in-tick`.
 *
 * @module
 */

/// <reference lib="deno.unstable" />

type Node = Deno.lint.Node;

/** Phases whose Systems must be deterministic. */
const TICK_PHASES: ReadonlySet<string> = new Set(["preTick", "tick", "postTick"]);
/** Plugin and Behavior factories whose `systems` object may hold bare-function Systems. */
const SYSTEM_OWNERS: ReadonlySet<string> = new Set(["definePlugin", "defineBehavior"]);

const MESSAGE =
  "is nondeterministic inside a Tick-phase System: the same Seed and input would no longer give the same result.";
const HINT =
  "Use ctx.dt / ctx.time for time and ctx.random for random numbers. Frame phases (preRender, render, postRender) may read real time.";

/** The callee's name: `defineSystem` for `defineSystem(...)` and `engine.defineSystem(...)`. */
function calleeName(callee: Node): string | undefined {
  if (callee.type === "Identifier") return callee.name;
  if (callee.type === "MemberExpression" && callee.property.type === "Identifier") {
    return callee.property.name;
  }
  return undefined;
}

/** The static name of an object property key (`run`, `"run"`), if it has one. */
function propertyKeyName(property: Deno.lint.Property): string | undefined {
  const key = property.key;
  if (key.type === "Identifier" && !property.computed) return key.name;
  if (key.type === "Literal" && typeof key.value === "string") return key.value;
  return undefined;
}

/** `Date.now`, `performance.now` or `Math.random` as a member expression. */
function nondeterministicMember(callee: Node): string | undefined {
  if (callee.type !== "MemberExpression" || callee.computed) return undefined;
  if (callee.object.type !== "Identifier" || callee.property.type !== "Identifier") {
    return undefined;
  }
  const name = `${callee.object.name}.${callee.property.name}`;
  return name === "Date.now" || name === "performance.now" || name === "Math.random"
    ? `${name}()`
    : undefined;
}

/** True when `object` is the options of a `defineSystem` call in a Tick phase (absent phase = tick). */
function isTickSystemDefinition(object: Deno.lint.ObjectExpression): boolean {
  const call = object.parent;
  if (call.type !== "CallExpression" || call.arguments[0] !== object) return false;
  if (calleeName(call.callee) !== "defineSystem") return false;
  for (const property of object.properties) {
    if (property.type !== "Property" || propertyKeyName(property) !== "phase") continue;
    const value = property.value;
    return value.type === "Literal" && typeof value.value === "string" &&
      TICK_PHASES.has(value.value);
  }
  return true;
}

/** True when `object` is the `systems: {...}` literal of a definePlugin/defineBehavior call. */
function isSystemsObjectOfOwner(object: Deno.lint.ObjectExpression): boolean {
  const property = object.parent;
  if (property.type !== "Property" || propertyKeyName(property) !== "systems") return false;
  const options = property.parent;
  if (options.type !== "ObjectExpression") return false;
  const call = options.parent;
  if (call.type !== "CallExpression" || !call.arguments.includes(options)) return false;
  const name = calleeName(call.callee);
  return name !== undefined && SYSTEM_OWNERS.has(name);
}

/** True when the function is a Tick-phase System body (case a or b of the rule). */
function isTickSystemFunction(fn: Node): boolean {
  const property = parentOf(fn);
  if (property?.type !== "Property" || property.value !== fn) return false;
  const object = property.parent;
  if (object.type !== "ObjectExpression") return false;
  if (propertyKeyName(property) === "run" && isTickSystemDefinition(object)) return true;
  return isSystemsObjectOfOwner(object);
}

/** True when any enclosing function is a Tick-phase System body. */
function insideTickSystem(node: Node): boolean {
  for (let current = parentOf(node); current; current = parentOf(current)) {
    const isFunction = current.type === "ArrowFunctionExpression" ||
      current.type === "FunctionExpression";
    if (isFunction && isTickSystemFunction(current)) return true;
  }
  return false;
}

/** Every node but Program (and comments) has a parent. */
function parentOf(node: Node): Node | undefined {
  return "parent" in node ? (node as { readonly parent: Node }).parent : undefined;
}

const plugin: Deno.lint.Plugin = {
  name: "toyart",
  rules: {
    "no-nondeterminism-in-tick": {
      create(context) {
        const report = (node: Node, what: string) => {
          if (!insideTickSystem(node)) return;
          context.report({ node, message: `${what} ${MESSAGE}`, hint: HINT });
        };
        return {
          CallExpression(node) {
            const what = nondeterministicMember(node.callee);
            if (what !== undefined) report(node, what);
          },
          NewExpression(node) {
            if (node.callee.type === "Identifier" && node.callee.name === "Date") {
              report(node, "new Date()");
            }
          },
        };
      },
    },
  },
};

export default plugin;
