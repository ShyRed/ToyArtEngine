/**
 * Seeded sample data for any core `Fields` schema (M04 §5.4): valid, mostly non-default values for
 * every field, some number fields `-0`, never a non-finite number. The serialization round-trip
 * tests build one test Entity per registered Component from it, so a new Component is covered
 * without writing data by hand.
 *
 * @module
 */

import type { EntityId } from "../ecs/entity.ts";
import { assertNever, type FieldDef, type Fields } from "../ecs/schema.ts";

/** Options of {@link sampleData}. */
export interface SampleDataOptions {
  /** Value of every `entity` field (an Entity the test spawned first). Default null. */
  readonly entity?: EntityId | null;
}

/** Deterministic number source (mulberry32), one per sampleData call. */
class SampleRandom {
  #state: number;
  /** How many numbers were drawn; every third bounded-at-zero number field becomes -0. */
  numbers = 0;

  constructor(seed: number) {
    this.#state = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  }

  /** Uniform in [0, 1). */
  next(): number {
    this.#state = (this.#state + 0x6d2b79f5) >>> 0;
    let t = this.#state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [0, count). */
  index(count: number): number {
    return Math.floor(this.next() * count);
  }
}

/**
 * Valid data for `fields` with seeded, mostly non-default values: numbers in range (some `-0`
 * where 0 is in range), integers, enums and variant cases other than the default where possible,
 * unit quaternions, ordered ranges, one or two list items, present optional fields, Asset IDs and
 * Stable IDs of the right format. Entity fields get `options.entity` (default null).
 */
export function sampleData(
  fields: Fields,
  seed: number,
  options: SampleDataOptions = {},
): Record<string, unknown> {
  const random = new SampleRandom(seed);
  return sampleObject(fields, random, options.entity ?? null);
}

function sampleObject(
  fields: Fields,
  random: SampleRandom,
  entity: EntityId | null,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(fields)) out[key] = sampleValue(fields[key], random, entity);
  return out;
}

/** A number in [min, max] that differs from `fallback` where possible; every third may be -0. */
function sampleNumber(
  random: SampleRandom,
  fallback: number,
  min: number | undefined,
  max: number | undefined,
  integer: boolean,
): number {
  random.numbers++;
  const low = min ?? (integer ? -50 : -10);
  const high = max ?? (integer ? 50 : 10);
  if (!integer && random.numbers % 3 === 0 && low <= 0 && high >= 0) return -0;
  for (let attempt = 0; attempt < 4; attempt++) {
    const raw = low + random.next() * (high - low);
    const value = integer ? Math.min(high, Math.max(low, Math.round(raw))) : round(raw);
    const clamped = Math.min(high, Math.max(low, value));
    if (clamped !== fallback || low === high) return clamped;
  }
  return low;
}

/** Three decimals keep values readable in failing test output. */
function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

const ASSET_PREFIX: Readonly<Record<string, string>> = {
  mesh: "mesh",
  texture: "texture",
  level: "level",
  prefab: "prefab",
  animationGraph: "anim",
  data: "data",
  audio: "audio",
  midi: "midi",
  dialogue: "dialogue",
  worldTransformation: "transformation",
};

function sampleString(def: Extract<FieldDef, { kind: "string" }>, random: SampleRandom): string {
  const suffix = random.index(1000);
  let text: string;
  if (def.format === "assetId") {
    const type = def.assetType ?? "";
    const prefix = type !== "" && Object.hasOwn(ASSET_PREFIX, type) ? ASSET_PREFIX[type] : "data";
    text = `${prefix}.sample-${suffix}`;
  } else if (def.format === "stableId") {
    text = `sample-${suffix}`;
  } else {
    text = `sample ${suffix}`;
  }
  return def.maxLength === undefined ? text : text.slice(0, def.maxLength);
}

/** One valid value of `def`. */
function sampleValue(def: FieldDef, random: SampleRandom, entity: EntityId | null): unknown {
  switch (def.kind) {
    case "number":
      return sampleNumber(random, def.default, def.min, def.max, false);
    case "integer":
      return sampleNumber(random, def.default, def.min, def.max, true);
    case "tick":
      return 100 + random.index(900);
    case "boolean":
      return !def.default;
    case "string":
      return sampleString(def, random);
    case "enum": {
      const others = def.values.filter((value) => value !== def.default);
      return others.length === 0 ? def.default : others[random.index(others.length)];
    }
    case "literal":
      return def.value;
    case "color":
      return `#${(0x100000 + random.index(0xefffff)).toString(16).padStart(6, "0")}`;
    case "hex":
      return `#${(0x100000 + random.index(0xefffff)).toString(16).padStart(6, "0")}`;
    case "vec2":
      return {
        x: sampleNumber(random, 0, -10, 10, false),
        y: sampleNumber(random, 0, -10, 10, false),
      };
    case "vec3":
      return {
        x: sampleNumber(random, 0, -10, 10, false),
        y: sampleNumber(random, 0, -10, 10, false),
        z: sampleNumber(random, 0, -10, 10, false),
      };
    case "quat": {
      const angle = 0.1 + random.next() * 3;
      return { x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) };
    }
    case "range": {
      const a = sampleNumber(random, def.default[0], def.min, def.max, false);
      const b = sampleNumber(random, def.default[1], def.min, def.max, false);
      return a <= b ? [a, b] : [b, a];
    }
    case "entity":
      return entity;
    case "list": {
      const count = Math.min(def.maxLength, 1 + random.index(2));
      const items: unknown[] = [];
      for (let i = 0; i < count; i++) items.push(sampleValue(def.item, random, entity));
      return items;
    }
    case "object":
      return sampleObject(def.fields, random, entity);
    case "record": {
      const keys = def.keys ?? ["alpha", "beta"].slice(0, 1 + random.index(2));
      const out: Record<string, unknown> = {};
      for (const key of keys) out[key] = sampleValue(def.value, random, entity);
      return out;
    }
    case "variant": {
      const names = Object.keys(def.cases);
      const others = names.filter((name) => name !== def.default);
      const caseName = others.length === 0 ? def.default : others[random.index(others.length)];
      return { [def.tag]: caseName, ...sampleObject(def.cases[caseName], random, entity) };
    }
    case "optional":
      return sampleValue(def.field, random, entity);
    default:
      return assertNever(def);
  }
}
