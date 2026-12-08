/**
 * Test helpers (not exported by `mod.ts`): stand-ins for the three.js module, so backend tests run
 * in Deno without a GPU.
 *
 * - {@link standIn}: every property read gives another stand-in, calls and `new` return stand-ins,
 *   writes are kept (so a test can install its own constructor, e.g. `three.PointLight = ...`), and
 *   numeric use reads as 0. A stand-in is not a thenable, so `await` on one resolves at once.
 * - {@link recordingThree}: a module whose constructed objects (materials included, which stay
 *   subclassable) record every changed property write, every call and every construction while
 *   the recorder is armed, as `"Kind.path"` strings; TSL `uniform()` returns a stand-in whose
 *   `value` holds what was written. The style write audit (U1) is built on it.
 *
 * @module
 */

import type { ThreeModule } from "./three_types.ts";

/** A stand-in for any three.js value (see the module doc). */
export function standIn(): Record<PropertyKey, unknown> {
  const written = new Map<PropertyKey, unknown>();
  return new Proxy(function standInFunction() {}, {
    get(_target, key) {
      if (key === "then") return undefined;
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === Symbol.iterator) return function* () {};
      if (!written.has(key)) written.set(key, standIn());
      return written.get(key);
    },
    set(_target, key, value) {
      written.set(key, value);
      return true;
    },
    apply: () => standIn(),
    construct: () => standIn(),
  }) as unknown as Record<PropertyKey, unknown>;
}

/** A stand-in three.js module whose members can be replaced through the returned record. */
export function standInThree(): {
  readonly three: ThreeModule;
  readonly members: Record<PropertyKey, unknown>;
} {
  const members = standIn();
  return { three: members as unknown as ThreeModule, members };
}

/** A stand-in TSL uniform: `value` holds what was last written; group and name calls chain. */
export function standInUniform(value: unknown): Record<PropertyKey, unknown> {
  const node = standIn();
  node.value = value;
  node.setGroup = () => node;
  node.setName = () => node;
  node.onObjectUpdate = () => node;
  return node;
}

/** What a recording module saw while armed. */
export interface WriteRecorder {
  /** `"Kind.path"` for writes that changed a value, `"Kind.path()"` for calls, `"new Kind"`. */
  readonly events: string[];
  armed: boolean;
}

/** Members whose names end in this are material classes (subclassable recording classes). */
const MATERIAL_SUFFIX = "Material";

/**
 * Wraps `target` so property reads of missing keys give recording children, writes that change a
 * value are recorded, and calls of missing methods are recorded. For a stand-in (a function
 * target) only written keys and `prototype` are real; a material instance also exposes its class.
 */
function recording(
  target: object,
  kind: string,
  recorder: WriteRecorder,
  standInTarget = typeof target === "function",
): Record<PropertyKey, unknown> {
  // Stand-ins keep reads and writes in `values` (a function target's own `name` or `length` must
  // never shadow a stand-in member); material instances use the real object and its class.
  const values = new Map<PropertyKey, unknown>();
  const has = (object: object, key: PropertyKey) =>
    standInTarget ? values.has(key) : Reflect.has(object, key);
  const proxy: Record<PropertyKey, unknown> = new Proxy(target, {
    get(object, key, receiver) {
      if (key === "then") return undefined;
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === Symbol.iterator) return function* () {};
      if (standInTarget && key === "prototype") return Reflect.get(object, key);
      if (has(object, key)) {
        return standInTarget ? values.get(key) : Reflect.get(object, key, receiver);
      }
      const child = recording(function child() {}, `${kind}.${String(key)}`, recorder);
      if (standInTarget) values.set(key, child);
      else Reflect.set(object, key, child);
      return child;
    },
    set(object, key, value) {
      const before = has(object, key)
        ? (standInTarget ? values.get(key) : Reflect.get(object, key))
        : undefined;
      if (recorder.armed && !Object.is(before, value)) {
        recorder.events.push(`${kind}.${String(key)}`);
      }
      if (standInTarget) {
        values.set(key, value);
        return true;
      }
      return Reflect.set(object, key, value);
    },
    apply() {
      if (recorder.armed) recorder.events.push(`${kind}()`);
      return recording(function result() {}, `${kind}()`, recorder);
    },
    construct(_object, args) {
      if (recorder.armed) recorder.events.push(`new ${kind}`);
      const instance = recording(function instance() {}, kind, recorder);
      // Meshes keep their constructor geometry and material, attributes their array, like three.js.
      const armed = recorder.armed;
      recorder.armed = false;
      if (kind.endsWith("Mesh") && args.length >= 2) {
        instance.geometry = args[0];
        instance.material = args[1];
      }
      if (kind.endsWith("Attribute") && ArrayBuffer.isView(args[0])) instance.array = args[0];
      recorder.armed = armed;
      return instance;
    },
  }) as Record<PropertyKey, unknown>;
  return proxy;
}

/** A recording stand-in three.js module (see the module doc). */
export function recordingThree(): {
  readonly three: ThreeModule;
  readonly recorder: WriteRecorder;
} {
  const recorder: WriteRecorder = { events: [], armed: false };
  const classes = new Map<string, unknown>();
  const tsl = recording(function tsl() {}, "TSL", recorder);
  tsl.uniform = (value: unknown) => {
    if (recorder.armed) recorder.events.push("TSL.uniform()");
    return standInUniform(value);
  };
  const module = recording(function three() {}, "three", recorder);
  const three = new Proxy(module, {
    get(object, key, receiver) {
      if (key === "TSL") return tsl;
      if (typeof key === "string" && key.endsWith(MATERIAL_SUFFIX)) {
        let cls = classes.get(key);
        if (cls === undefined) {
          cls = materialClass(key, recorder);
          classes.set(key, cls);
        }
        return cls;
      }
      return Reflect.get(object, key, receiver);
    },
  });
  return { three: three as unknown as ThreeModule, recorder };
}

/** A subclassable material base class whose instances record like {@link recording}. */
function materialClass(kind: string, recorder: WriteRecorder): unknown {
  return class RecordingMaterial {
    constructor() {
      if (recorder.armed) recorder.events.push(`new ${kind}`);
      return recording(this, kind, recorder, false);
    }
  };
}

/** Node methods and swizzles a graph may call on a uniform; each returns a fresh stand-in. */
const NODE_MEMBERS = [
  "add",
  "sub",
  "mul",
  "div",
  "dot",
  "max",
  "min",
  "pow",
  "clamp",
  "saturate",
  "oneMinus",
  "negate",
  "normalize",
  "length",
  "abs",
  "fract",
  "sin",
  "cos",
  "sqrt",
  "lessThan",
  "greaterThan",
  "greaterThanEqual",
  "toVar",
  "assign",
  "addAssign",
  "mulAssign",
];

/** Shared methods of the plain uniforms: node methods and swizzles return stand-ins. */
class PlainUniformBase {
  readonly isNode = true;

  setGroup(): this {
    return this;
  }

  setName(): this {
    return this;
  }

  onObjectUpdate(): this {
    return this;
  }
}
for (const name of NODE_MEMBERS) {
  Object.defineProperty(PlainUniformBase.prototype, name, { value: () => standIn() });
}
for (const name of ["x", "y", "z", "w", "xy", "xz", "zw", "xyz", "rgb"]) {
  Object.defineProperty(PlainUniformBase.prototype, name, { get: () => standIn() });
}

/** A number uniform whose `value` field only ever holds numbers (stays an unboxed double). */
class NumberUniform extends PlainUniformBase {
  /** Initialized with a double, so V8 keeps the field an unboxed double from the start. */
  value = 0.5;

  constructor(value: number) {
    super();
    this.value = value;
  }
}

/** A uniform holding an object (a color). */
class ObjectUniform extends PlainUniformBase {
  value: unknown;

  constructor(value: unknown) {
    super();
    this.value = value;
  }
}

/**
 * A plain (non-Proxy) uniform for allocation gates: `value` is an ordinary field, so writing it
 * measures the code under test rather than Proxy traps (numbers and colors use separate classes,
 * so number fields stay unboxed doubles); node methods return stand-ins.
 */
export function plainUniform(value: unknown): unknown {
  return typeof value === "number" ? new NumberUniform(value) : new ObjectUniform(value);
}
