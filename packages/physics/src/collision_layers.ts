/**
 * Collision Layers (PHY-04, M02 contract §4.2): named groups that decide which colliders interact.
 * Everything collides with everything except the listed ignored pairs (symmetric by construction).
 *
 * Layer `i` (registration order: defaults, then `PhysicsOptions.layers`) owns membership bit `i`;
 * a collider's Rapier collision groups are `((1 << i) << 16) | filterMask(i)`. Solver groups are not
 * layer-based: they hold one of three internal solver classes (below).
 *
 * @module
 */

import { didYouMean } from "@toyart/core";
import { physicsErrors } from "./physics_errors.ts";

/** Layer names. Games add names by augmenting "@toyart/engine" and listing them in createGame({ physics: { layers } }). */
export interface CollisionLayers {
  world: true;
  player: true;
  npc: true;
  prop: true;
  pickup: true;
  trigger: true;
}

/** One Collision Layer name. */
export type CollisionLayer = keyof CollisionLayers & string;

/** The built-in layers, in bit order. */
export const DEFAULT_COLLISION_LAYERS: readonly [
  "world",
  "player",
  "npc",
  "prop",
  "pickup",
  "trigger",
] = Object.freeze(["world", "player", "npc", "prop", "pickup", "trigger"] as const);

/**
 * Everything collides with everything except these pairs (symmetric by construction). Pickups and
 * triggers are sensors only gameplay movers need to touch, so testing them against static `world`
 * geometry or each other would only cost broad-phase pairs. Props do enter triggers but never pick up.
 */
export const DEFAULT_IGNORED_LAYER_PAIRS: readonly [
  readonly ["pickup", "world"],
  readonly ["pickup", "prop"],
  readonly ["pickup", "pickup"],
  readonly ["trigger", "world"],
  readonly ["trigger", "pickup"],
  readonly ["trigger", "trigger"],
] = Object.freeze(
  [
    ["pickup", "world"],
    ["pickup", "prop"],
    ["pickup", "pickup"],
    ["trigger", "world"],
    ["trigger", "pickup"],
    ["trigger", "trigger"],
  ] as const,
);

/** At most this many layers (16 membership bits of a Rapier interaction group). */
export const MAX_COLLISION_LAYERS = 16;

/** Valid layer names: camelCase. */
export const COLLISION_LAYER_NAME = /^[a-z][a-zA-Z0-9]*$/;

/**
 * Internal solver classes (Rapier solver groups, §4.2). Static-driven and driven-driven pairs keep
 * contacts and events but get no contact force, so a lift touching its shaft walls is never stopped.
 */
export const SOLVER_CLASS = Object.freeze({
  /** Body-less colliders and fixed bodies: membership 1, filter DEFAULT. */
  STATIC: 0x00010004,
  /** kinematicPosition and kinematicVelocity (driven dynamic bodies): membership 2, filter DEFAULT. */
  DRIVEN: 0x00020004,
  /** Dynamic bodies and character capsules: membership 4, filter all. */
  DEFAULT: 0x00040007,
});

/** Query groups: membership in every layer, filter = the listed layers (membership test only, §4.2). */
const ALL_MEMBERSHIPS = 0xffff0000;

/** Entries of the query-mask cache (LRU by last use). */
const MASK_CACHE_SIZE = 16;

/**
 * Internal: the resolved layer table of one physics Plugin. Maps layer names to bits, Rapier
 * collision groups and query masks. Pure (no Rapier); shared by the Rapier and the fake backend.
 */
export class LayerTable {
  /** Layer names in bit order. */
  readonly names: readonly CollisionLayer[];
  readonly #indexByName = new Map<string, number>();
  /** Per layer: the bits of the layers it collides with. */
  readonly #filters: number[] = [];
  /** Cached query masks: the layer list each was built from, its mask and its last use. */
  readonly #cacheLists: (readonly string[])[] = [];
  readonly #cacheMasks: number[] = [];
  readonly #cacheUses: number[] = [];
  #uses = 0;

  /** `names` and `ignoredPairs` must be validated already (resolvePhysicsOptions). */
  constructor(
    names: readonly CollisionLayer[],
    ignoredPairs: readonly (readonly [CollisionLayer, CollisionLayer])[],
  ) {
    this.names = names;
    names.forEach((name, index) => this.#indexByName.set(name, index));
    const all = (1 << names.length) - 1;
    for (let i = 0; i < names.length; i++) this.#filters.push(all);
    for (const [a, b] of ignoredPairs) {
      const ia = this.#indexByName.get(a);
      const ib = this.#indexByName.get(b);
      if (ia === undefined || ib === undefined) continue;
      this.#filters[ia] &= ~(1 << ib);
      this.#filters[ib] &= ~(1 << ia);
    }
  }

  /** Bit index of a layer, or -1 when unknown. */
  indexOf(name: string): number {
    return this.#indexByName.get(name) ?? -1;
  }

  /** Bits of the layers `index` collides with. */
  filterMask(index: number): number {
    return this.#filters[index];
  }

  /** Rapier collision groups of a collider on layer `index`: `((1 << i) << 16) | filterMask(i)`. */
  collisionGroups(index: number): number {
    return (((1 << index) << 16) | this.#filters[index]) >>> 0;
  }

  /** Do layers `a` and `b` collide (not an ignored pair)? */
  collides(a: number, b: number): boolean {
    return (this.#filters[a] & (1 << b)) !== 0;
  }

  /**
   * Membership mask of a query layer list (bit i = layer i listed); every layer when omitted.
   * Cached by list content (16 entries, LRU), so an inline array literal allocates nothing on a
   * hit. Unknown names throw TAE6101 (did-you-mean) on every call.
   */
  queryMask(layers: readonly string[] | undefined, site: string): number {
    if (layers === undefined) return (1 << this.names.length) - 1;
    this.#uses++;
    for (let entry = 0; entry < this.#cacheLists.length; entry++) {
      if (sameList(this.#cacheLists[entry], layers)) {
        this.#cacheUses[entry] = this.#uses;
        return this.#cacheMasks[entry];
      }
    }
    let mask = 0;
    for (const name of layers) {
      const index = this.indexOf(name);
      if (index < 0) {
        throw physicsErrors.unknownCollisionLayer({
          layer: name,
          site,
          candidates: didYouMean(name, this.names),
        });
      }
      mask |= 1 << index;
    }
    this.#remember([...layers], mask);
    return mask;
  }

  /** Rapier query filter groups for a membership mask (see {@link queryMask}). */
  static queryGroups(mask: number): number {
    return (ALL_MEMBERSHIPS | mask) >>> 0;
  }

  #remember(list: readonly string[], mask: number): void {
    if (this.#cacheLists.length < MASK_CACHE_SIZE) {
      this.#cacheLists.push(list);
      this.#cacheMasks.push(mask);
      this.#cacheUses.push(this.#uses);
      return;
    }
    let oldest = 0;
    for (let entry = 1; entry < MASK_CACHE_SIZE; entry++) {
      if (this.#cacheUses[entry] < this.#cacheUses[oldest]) oldest = entry;
    }
    this.#cacheLists[oldest] = list;
    this.#cacheMasks[oldest] = mask;
    this.#cacheUses[oldest] = this.#uses;
  }

  /** Number of cached query masks (tests). */
  get cacheSize(): number {
    return this.#cacheLists.length;
  }

  /** Forget every cached query mask (physics.reset()). */
  clearCache(): void {
    this.#cacheLists.length = 0;
    this.#cacheMasks.length = 0;
    this.#cacheUses.length = 0;
  }
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
